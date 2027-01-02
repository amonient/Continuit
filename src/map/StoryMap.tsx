import "@xyflow/react/dist/base.css";
import {
  getViewportForBounds,
  Panel,
  ReactFlow,
  ReactFlowProvider,
  useReactFlow,
  useViewport,
  type EdgeChangeset,
  type FinalConnectionState,
  type NodeChangeset,
  type Viewport,
} from "@xyflow/react";
import {
  useDeferredValue,
  useEffect,
  useMemo,
  useRef,
  useState,
  type MouseEvent as ReactMouseEvent,
  type ReactNode,
  type RefObject,
} from "react";
import { AlertIcon } from "../alerts/AlertIcon";
import { hideWay, keyOf, useAlerts } from "../alerts/alerts";
import { Icon } from "../components/fields";
import { editor, scenesIn, useEditor } from "../editor/editor";
import { arrange, cardHeight, cardWidth, carryNotes, type Position } from "../story/arrange";
import { addScene, leastUsed, newId, setQuest } from "../story/create";
import { setExit } from "../story/links";
import { sceneNow, useSimulator } from "../simulator/simulator";
import type { ViewId } from "../components/MapPane";
import { laneAt, type Lane } from "../lanes/arrange";
import { Bands } from "../lanes/Bands";
import type { Effects } from "../lanes/effects";
import { drawParts, drawTies, withEndings, type PartNode } from "../lanes/graph";
import { LaneNames, laneNamesWidth } from "../lanes/LaneNames";
import { PartCard } from "../lanes/PartCard";
import { useLanes } from "../lanes/useLanes";
import type { Project, StickyNote } from "../story/model";
import { scenesUsing, searchScenes } from "../story/usage";
import { FindBar } from "./FindBar";
import { drawLinks, drawScenes, type LinkEdge, type SceneNode } from "./graph";
import { LinkLine } from "./LinkLine";
import { Overview, sceneAt } from "./Overview";
import { SceneCard } from "./SceneCard";
import { drawNotes, StickyCard, type NoteNode } from "./StickyCard";
import { drawWalks, glowOf } from "./way";

const nodeTypes = { scene: SceneCard, part: PartCard, note: StickyCard };
const edgeTypes = { link: LinkLine };

/** Further out than this, scenes only show their names. */
const farZoom = 0.45;
/** Further out than this, the story is drawn as one picture. */
const overviewZoom = 0.2;
/** Further out than this, even the names are hard to read. */
const readableZoom = 0.3;
const minZoom = 0.03;

const noNodes: MapNode[] = [];
const noNotes: StickyNote[] = [];
const noEdges: LinkEdge[] = [];

type MapNode = SceneNode | PartNode | NoteNode;

/** Where a view was left, to come back to. */
export interface Left {
  at: Viewport;
  /** The scene that was selected. */
  selected: string | null;
}

interface Props {
  /** The map as the author arranged it, or a lane for every quest. */
  view: ViewId;
  /** What the quests mean for the endings, for the lanes. */
  effects: Effects;
  left: RefObject<Partial<Record<ViewId, Left>>>;
  /** The switch between views, which shares the top of the map. */
  children: ReactNode;
}

export function StoryMap(props: Props) {
  return (
    <ReactFlowProvider>
      <Map {...props} />
    </ReactFlowProvider>
  );
}

function Map({ view, effects, left, children }: Props) {
  const project = useEditor((s) => s.project!);
  const selection = useEditor((s) => s.selection);
  const highlight = useEditor((s) => s.highlight);
  const isPlaying = useSimulator((s) => s.mode === "play");
  // Nothing is being edited while playing. Choosing a scene goes back to that.
  const picked = useMemo(() => (isPlaying ? [] : scenesIn(selection)), [selection, isPlaying]);
  /** The one that is open, when it is only one. */
  const selectedId = picked.length === 1 ? picked[0]! : null;

  const lanes = useLanes(project, view === "lanes", effects);
  const places = lanes?.places ?? project.layout.scenes;

  const [search, setSearch] = useState("");
  const searchInput = useRef<HTMLInputElement>(null);
  const wanted = useDeferredValue(search.trim());
  const byId = useAlerts((s) => s.byId);
  const unproven = useAlerts((s) => s.unproven);
  const way = useAlerts((s) => s.way);
  // Searching takes over the map until it is done.
  const glow = useMemo(
    () => (way?.route && !wanted ? glowOf(way.route, way.alert.severity) : null),
    [way, wanted],
  );
  const playing = useSimulator((s) => (s.mode === "play" ? sceneNow(s) : null));
  const checked = useMemo(
    () => ({ byId, unproven, glow, playing }),
    [byId, unproven, glow, playing],
  );
  // Kept while its contents stay the same, so that typing does not redraw the map.
  const pointedOut = useSteady(
    useMemo(() => {
      if (wanted) return searchScenes(project, wanted);
      if (glow) {
        const there = [...glow.scenes].filter((id) => project.scenes[id]);
        return new globalThis.Map(there.map((id) => [id, ""]));
      }
      return highlight && scenesUsing(project, highlight.id);
    }, [project, wanted, glow, highlight]),
  );
  /** The quest that is pointed out, whose whole lane is. */
  const litQuest = !wanted && !glow && highlight?.kind === "quests" ? highlight.id : null;
  const lit = useMemo(
    () => (lanes ? withEndings(pointedOut, lanes, litQuest) : pointedOut),
    [lanes, pointedOut, litQuest],
  );

  const [nodes, setNodes] = useState(() => drawScenes(project, places, lit, checked, []));
  useEffect(
    () => setNodes((last) => drawScenes(project, places, lit, checked, last)),
    [project, places, lit, checked],
  );
  /** The scenes with an outline. A box starts by taking it off the one that is open. */
  const outlined = useRef(new Set(picked));
  useEffect(() => {
    const all = new Set(picked);
    outlined.current = new Set(picked);
    setNodes((last) =>
      last.map((node) => {
        const selected = all.has(node.id);
        return node.selected === selected ? node : { ...node, selected };
      }),
    );
  }, [picked]);

  // The lanes put scenes elsewhere, so what is written between them means nothing there.
  const written = lanes ? noNotes : (project.layout.notes ?? noNotes);
  const [notes, setNotes] = useState(() => drawNotes(written, []));
  useEffect(() => setNotes((last) => drawNotes(written, last)), [written]);
  useEffect(() => {
    if (selectedId) setNotes((last) => last.map((note) => (note.selected ? { ...note, selected: false } : note)));
  }, [selectedId]);

  const [selectedLink, setSelectedLink] = useState<string | null>(null);
  const [drawn, setDrawn] = useState(() => new globalThis.Map<string, LinkEdge>());
  useEffect(
    () => setDrawn((last) => drawLinks(project.scenes, lit, checked, selectedLink, last)),
    [project.scenes, lit, checked, selectedLink],
  );
  const parts = useMemo(() => lanes && drawParts(lanes, lit, litQuest), [lanes, lit, litQuest]);
  const foundNotes = useMemo(() => {
    const lower = wanted.toLowerCase();
    return lower ? written.filter(({ text }) => text?.toLowerCase().includes(lower)) : noNotes;
  }, [written, wanted]);
  const cards = useMemo<MapNode[]>(() => {
    const isFound = (id: string) => foundNotes.some((note) => note.id === id);
    const shown = wanted ? notes.map((note) => (isFound(note.id) ? note : { ...note, className: "dim" })) : notes;
    return [...(parts ?? []), ...shown, ...nodes];
  }, [parts, notes, nodes, wanted, foundNotes]);
  const ties = useMemo(
    () => (lanes ? drawTies(lanes, project, lit, litQuest) : []),
    [lanes, project, lit, litQuest],
  );
  const edges = useMemo(() => {
    const links = [...ties, ...drawn.values()];
    if (!glow) return links;
    // What glows goes on top.
    const isLit = (link: LinkEdge) => glow.links.has(link.id);
    const walks = drawWalks(glow).filter((w) => project.scenes[w.source] && project.scenes[w.target]);
    return [...links.filter((l) => !isLit(l)), ...links.filter(isLit), ...walks];
  }, [drawn, ties, glow, project.scenes]);

  const flow = useReactFlow<MapNode, LinkEdge>();
  const frame = useRef<HTMLDivElement>(null);
  const [detail, setDetail] = useState<"full" | "names" | "none">(() =>
    detailAt(left.current[view]?.at.zoom ?? 1),
  );
  const isOverview = detail === "none";
  /** The lane that a scene is being dragged to. */
  const [target, setTarget] = useState<Lane | null>(null);

  /**
   * Where to look from to see some scenes. The library can only do this for
   * scenes it has drawn, which leaves out those off the screen.
   */
  function viewOf(ids: string[], min: number, max: number, notes = noNotes): Viewport {
    const { scenes } = project;
    let [left, top, right, bottom] = [Infinity, Infinity, -Infinity, -Infinity];
    for (const id of ids) {
      const place = places[id];
      if (!place || !scenes[id]) continue;
      left = Math.min(left, place.x);
      top = Math.min(top, place.y);
      right = Math.max(right, place.x + cardWidth);
      bottom = Math.max(bottom, place.y + cardHeight(scenes[id]));
    }
    for (const { x, y, width, height } of notes) {
      left = Math.min(left, x);
      top = Math.min(top, y);
      right = Math.max(right, x + width);
      bottom = Math.max(bottom, y + height);
    }
    return viewOfArea(left, top, right, bottom, min, max);
  }

  function viewOfArea(
    left: number,
    top: number,
    right: number,
    bottom: number,
    min: number,
    max: number,
  ): Viewport {
    const { width, height } = frame.current!.getBoundingClientRect();
    // Nothing to see, or nowhere to see it, as in a minimised window.
    if (left === Infinity || width === 0 || height === 0) return flow.getViewport();
    const bounds = { x: left, y: top, width: right - left, height: bottom - top };
    // Room for what floats along the edges.
    const names = lanes ? laneNamesWidth(width) : 0;
    const padding = { left: `${32 + names}px`, right: "32px", top: "84px", bottom: "64px" } as const;
    return getViewportForBounds(bounds, width, height, min, max, padding);
  }

  /** The whole story, with the lanes that nothing is in yet. */
  function viewOfAll(max: number): Viewport {
    if (!lanes) return viewOf(Object.keys(places), minZoom, max, written);
    const { top, height } = lanes.lanes.at(-1)!;
    return viewOfArea(0, 0, lanes.width, top + height, minZoom, max);
  }

  function show(ids: string[], min: number, max: number) {
    void flow.setViewport(viewOf(ids, min, max), { duration: glide() });
  }

  /** Brings scenes into view, unless they are there already. */
  function reveal(ids: string[]) {
    const { scenes } = project;
    const bounds = frame.current!.getBoundingClientRect();
    const outside = ids.filter((id) => {
      const [place, scene] = [places[id], scenes[id]];
      // The lanes can be a moment behind the story.
      if (!place || !scene) return false;
      const middle = { x: place.x + cardWidth / 2, y: place.y + cardHeight(scene) / 2 };
      const at = flow.flowToScreenPosition(middle);
      const { right, top, bottom } = bounds;
      const left = bounds.left + (lanes ? laneNamesWidth(bounds.width) : 0);
      return at.x < left || at.x > right || at.y < top || at.y > bottom;
    });
    if (outside.length === 0) return;
    const closest = Math.max(flow.getZoom(), 0.6);
    if (ids.length === 1) show(ids, closest, closest);
    else show(ids, minZoom, 1);
  }

  const isReady = useRef(false);
  useEffect(() => {
    if (isReady.current && selectedId) reveal([selectedId]);
  }, [selectedId]);
  // An edit can send a scene far off in the lanes, where nobody put it by hand.
  const laid = lanes && selectedId ? places[selectedId] : undefined;
  useEffect(() => {
    if (isReady.current && laid) reveal([selectedId!]);
  }, [laid?.x, laid?.y]);
  useEffect(() => {
    if (isReady.current && highlight) {
      reveal([...scenesUsing(editor.state.project!, highlight.id).keys()]);
    }
  }, [highlight]);
  useEffect(() => {
    if (!isReady.current || !glow) return;
    const { scenes } = editor.state.project!;
    reveal([...glow.scenes].filter((id) => scenes[id]));
    // Only when another way is shown, not each time the story is checked again.
  }, [way && glow ? keyOf(way.alert) : null]);

  useEffect(() => {
    if (isReady.current && playing && editor.state.project!.scenes[playing]) reveal([playing]);
  }, [playing]);

  function onInit() {
    // This comes a moment late, when the map may be gone already.
    if (!frame.current) return;
    isReady.current = true;
    const before = left.current[view];
    if (!before) showStart();
    // Something else was chosen in the other view meanwhile.
    else if (selectedId && selectedId !== before.selected) reveal([selectedId]);
  }

  /** Shows the whole story, or its start when that would be too small to read. */
  function showStart() {
    const { start: first } = project.settings;
    const whole = viewOfAll(1);
    const start = first && places[first];
    if (whole.zoom >= readableZoom || !start) return void flow.setViewport(whole);
    const { width, height } = frame.current!.getBoundingClientRect();
    if (lanes) {
      // As many lanes as can be read, from where the story begins.
      const { top, height: last } = lanes.lanes.at(-1)!;
      const zoom = Math.max(farZoom, Math.min(0.65, (height - 148) / (top + last)));
      return void flow.setViewport({ x: 32 + laneNamesWidth(width), y: 84, zoom });
    }
    void flow.setViewport({
      x: Math.min(width * 0.15, 120) - start.x * 0.8,
      y: height / 2 - (start.y + 60) * 0.8,
      zoom: 0.8,
    });
  }

  function fit() {
    const whole = viewOfAll(1);
    // The middle of a long story says little without the ends of its lanes.
    if (lanes && whole.zoom <= minZoom) showStart();
    else void flow.setViewport(whole, { duration: glide() });
  }

  function onNodesChange(changes: NodeChangeset<SceneNode>) {
    setNodes((last) => changes.applyTo(last));
    setNotes((last) => (changes as unknown as NodeChangeset<NoteNode>).applyTo(last));

    const isNote = (id: string) => written.some((note) => note.id === id);
    const clicked = changes.getByType("select");
    const chosen = clicked.filter((change) => change.selected);
    const scenes = outlined.current;
    for (const { id, selected } of clicked) {
      if (isNote(id)) continue;
      if (selected) scenes.add(id);
      else scenes.delete(id);
    }
    // Everything there is to a note is on the map.
    if (chosen.length === 1 && isNote(chosen[0]!.id) && scenes.size === 0) {
      if (picked.length > 0) editor.select(null);
    }
    // One scene stays open when only a link is chosen instead.
    else if (clicked.length > 0 && (scenes.size > 0 || picked.length > 1)) editor.selectScenes([...scenes]);
    const gone = new Set(changes.getByType("remove").map(({ id }) => id));
    if (gone.size > 0) {
      editor.edit((p) => {
        p.layout.notes = p.layout.notes?.filter(({ id }) => !gone.has(id));
      });
    }

    const moves = changes
      .getByType("position")
      .flatMap(({ id, position, dragging }) => (position && !dragging ? [{ id, to: position }] : []));
    if (moves.length > 0 && lanes) {
      setTarget(null);
      const changed = moves.flatMap(({ id, to }) => {
        const quest = laneAt(lanes.lanes, middleOf(id, to.y)).quest?.id;
        return laneOf(id)?.quest?.id === quest ? [] : [{ id, quest }];
      });
      // In the lanes, only the lane is the author's to choose.
      if (changed.length === 0) setNodes((last) => drawScenes(project, places, lit, checked, last));
      else editor.edit((p) => changed.forEach(({ id, quest }) => setQuest(p, id, quest)));
    } else if (moves.length > 0) {
      editor.edit(
        (p) => {
          for (const { id, to } of moves) {
            const place = p.layout.scenes[id] ?? p.layout.notes?.find((note) => note.id === id);
            if (!place) continue;
            place.x = Math.round(to.x);
            place.y = Math.round(to.y);
          }
        },
        // Nudges with the arrow keys add up to one step of undo.
        { merge: `move ${moves.map((m) => m.id).join(" ")}` },
      );
    }
  }

  function middleOf(id: string, y: number): number {
    const scene = project.scenes[id];
    return y + (scene ? cardHeight(scene) / 2 : 0);
  }

  /** The lane that a scene is in. */
  function laneOf(id: string): Lane | undefined {
    const place = places[id];
    return lanes && place ? laneAt(lanes.lanes, middleOf(id, place.y)) : undefined;
  }

  function onEdgesChange(changes: EdgeChangeset<LinkEdge>) {
    for (const { id, selected } of changes.getByType("select")) {
      setSelectedLink((last) => (selected ? id : last === id ? null : last));
    }
    for (const { id } of changes.getByType("remove")) {
      const link = drawn.get(id)?.data;
      if (link) editor.edit((p) => setExit(p, link.scene, link.exit, "unset"));
    }
  }

  function link(from: string, exit: string, scene: string) {
    editor.edit((p) => setExit(p, from, exit, { scene }));
  }

  /** Links can end anywhere on a scene, or make a new one on empty ground. */
  function onConnectEnd(event: MouseEvent | TouchEvent, state: FinalConnectionState) {
    const from = state.fromHandle;
    if (state.isValid || !from?.id) return;
    const { clientX, clientY } = "changedTouches" in event ? event.changedTouches[0]! : event;
    const under = document.elementFromPoint(clientX, clientY);
    const scene = under?.closest<HTMLElement>(".react-flow__node")?.dataset.id;
    if (scene) return link(from.nodeId, from.id, scene);
    if (!under?.classList.contains("react-flow__pane")) return;
    const { x, y } = flow.screenToFlowPosition({ x: clientX, y: clientY });
    // It can be undone while the link is being drawn.
    const source = project.scenes[from.nodeId];
    if (!source) return;
    const { chapter, quest: own } = source;
    const quest = lanes ? laneAt(lanes.lanes, y).quest?.id : own;
    const exit = from.id;
    // The lanes say nothing about where on the map it should go.
    const near = lanes ? from.nodeId : { x, y: y - 29 };
    create(near, { ...(chapter && { chapter }), ...(quest && { quest }) }, (p, id) =>
      setExit(p, from.nodeId, exit, { scene: id }),
    );
  }

  function createIn(lane: Lane) {
    const quest = lane.quest?.id;
    const beside = Object.keys(project.scenes).findLast((id) => laneOf(id) === lane);
    create(beside, quest ? { quest } : {}, (p, id) => {
      // Nothing leads to it, so it is there to walk into.
      if (quest) p.scenes[id]!.open = {};
    });
  }

  function create(
    near: Position | string | undefined,
    within: { chapter?: string; quest?: string },
    then?: (project: Project, id: string) => void,
  ) {
    let id = "";
    editor.edit((p) => {
      id = addScene(p, "New scene", { ...(near && { near }), within });
      then?.(p, id);
    });
    editor.select({ kind: "scenes", id }, { naming: true });
  }

  function onPaneClick(event: ReactMouseEvent) {
    const at = flow.screenToFlowPosition({ x: event.clientX, y: event.clientY });
    const id = isOverview && sceneAt(project.scenes, places, at);
    if (id && (event.ctrlKey || event.metaKey)) {
      return editor.selectScenes(picked.includes(id) ? picked.filter((other) => other !== id) : [...picked, id]);
    }
    if (id) return editor.select({ kind: "scenes", id });
    editor.select(null);
    editor.clearHighlight();
    hideWay();
  }

  function onDoubleClick(event: ReactMouseEvent) {
    if (!(event.target as Element).classList.contains("react-flow__pane")) return;
    const { x, y } = flow.screenToFlowPosition({ x: event.clientX, y: event.clientY });
    const id = isOverview && sceneAt(project.scenes, places, { x, y });
    if (id) return show([id], 0.8, 0.8);
    if (lanes) createIn(laneAt(lanes.lanes, y));
    else create({ x: x - cardWidth / 2, y: y - 29 }, {});
  }

  /** Puts a note in the middle of what is on the screen, ready to be written. */
  function addNote() {
    const { left, top, width, height } = frame.current!.getBoundingClientRect();
    const middle = flow.screenToFlowPosition({ x: left + width / 2, y: top + height / 2 });
    const size = { width: 240, height: 140 };
    const at = { x: Math.round(middle.x - size.width / 2), y: Math.round(middle.y - size.height / 2) };
    // Not exactly on top of another.
    while (written.some(({ x, y }) => x === at.x && y === at.y)) Object.assign(at, { x: at.x + 24, y: at.y + 24 });
    const note: StickyNote = { id: newId("stickyNotes"), ...at, ...size, color: written.at(-1)?.color ?? leastUsed([]) };
    editor.edit((p) => {
      (p.layout.notes ??= []).push(note);
    });
    editor.select(null);
    editor.startNaming(note.id);
    if (detail !== "full") void flow.setViewport(viewOf([], 0.8, 0.8, [note]), { duration: glide() });
  }

  function tidy() {
    editor.edit((p) => {
      const next = arrange(editor.state.project!);
      if (p.layout.notes) p.layout.notes = carryNotes(editor.state.project!, next);
      p.layout.scenes = Object.fromEntries(next);
    });
    showStart();
  }

  const noteBy = (id: string) => foundNotes.find((note) => note.id === id);

  /** Goes to the next scene or note that is pointed out, from left to right. */
  function step(by: 1 | -1) {
    const place = (id: string) => places[id] ?? noteBy(id) ?? { x: 0, y: 0 };
    const ids = [...(lit?.keys() ?? []), ...foundNotes.map((note) => note.id)];
    // A way already has an order.
    if (!glow) ids.sort((a, b) => place(a).x - place(b).x || place(a).y - place(b).y);
    if (ids.length === 0) return;
    const current = selectedId ?? notes.find((note) => note.selected)?.id;
    const at = current ? ids.indexOf(current) : -1;
    const next = at < 0 ? (by > 0 ? 0 : ids.length - 1) : (at + by + ids.length) % ids.length;
    const id = ids[next]!;
    const note = noteBy(id);
    if (note) {
      editor.select(null);
      setNotes((last) => last.map((each) => ({ ...each, selected: each.id === id })));
      const zoom = Math.max(flow.getZoom(), 0.6);
      void flow.setViewport(viewOf([], zoom, zoom, [note]), { duration: glide() });
    } else if (id === selectedId) reveal([id]);
    else editor.select({ kind: "scenes", id });
  }

  function clear() {
    setSearch("");
    if (search) return;
    if (glow) hideWay();
    else editor.clearHighlight();
  }

  useEffect(() => {
    function onKeyDown(event: KeyboardEvent) {
      if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === "f") {
        event.preventDefault();
        searchInput.current?.focus();
        searchInput.current?.select();
      }
    }
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, []);

  const count = lit?.size ?? 0;
  const scenes = `${count.toLocaleString()} ${count === 1 ? "scene" : "scenes"}`;
  const highlighted = useEditor((s) => {
    const list = s.highlight && s.project?.world[s.highlight.kind];
    return list?.find((entity) => entity.id === s.highlight!.id)?.name ?? "";
  });
  const inNotes = `${foundNotes.length.toLocaleString()} ${foundNotes.length === 1 ? "note" : "notes"}`;
  const found = wanted
    ? foundNotes.length === 0
      ? scenes
      : count === 0
        ? inNotes
        : `${scenes}, ${inNotes}`
    : glow
      ? `Way there: ${scenes}`
      : highlight
        ? `${highlighted || "Untitled"}: ${count === 0 ? "no scenes" : scenes}`
        : "";

  return (
    <div
      ref={frame}
      data-far={detail === "names" || undefined}
      data-lanes={lanes !== null || undefined}
      className="group/map @container h-full"
      onDoubleClick={onDoubleClick}
    >
      <ReactFlow
        forceColorMode="light"
        nodes={isOverview ? noNodes : cards}
        edges={isOverview ? noEdges : edges}
        nodeTypes={nodeTypes}
        edgeTypes={edgeTypes}
        onNodesChange={(changes) => onNodesChange(changes as NodeChangeset<SceneNode>)}
        onNodeDrag={(_, { id, position }) => {
          if (!lanes) return;
          const over = laneAt(lanes.lanes, middleOf(id, position.y));
          setTarget(over === laneOf(id) ? null : over);
        }}
        onEdgesChange={onEdgesChange}
        onConnect={({ source, sourceHandle, target }) => {
          if (sourceHandle) link(source, sourceHandle, target);
        }}
        onConnectEnd={onConnectEnd}
        onPaneClick={onPaneClick}
        onNodeClick={(event, { id }) => {
          // A plain click on one of several opens it. The map itself leaves them as they are.
          const isPlain = !event.ctrlKey && !event.metaKey && !event.shiftKey;
          if (isPlain && picked.length > 1 && picked.includes(id)) editor.selectScenes([id]);
        }}
        onInit={onInit}
        onMove={(_, { zoom }) => setDetail(detailAt(zoom))}
        onMoveEnd={(_, at) => {
          left.current[view] = { at, selected: selectedId };
        }}
        defaultViewport={left.current[view]?.at}
        minZoom={minZoom}
        maxZoom={2}
        onlyRenderVisibleElements
        zoomOnDoubleClick={false}
        edgesFocusable={false}
        nodeDragThreshold={3}
        deleteKeyCode={["Delete", "Backspace"]}
        attributionPosition="bottom-center"
      >
        {isOverview && (
          <Overview
            project={project}
            places={places}
            notes={written}
            litNotes={wanted ? foundNotes : written}
            lit={lit}
            checked={checked}
            selected={picked}
            frame={frame}
          />
        )}
        {lanes && (
          <>
            <Bands lanes={lanes} target={target} />
            <LaneNames
              lanes={lanes.lanes}
              marked={target ? (target.quest?.id ?? null) : (litQuest ?? undefined)}
              onAddScene={createIn}
            />
          </>
        )}
        <Panel position="top-left" className="right-0 flex flex-wrap items-start justify-between gap-2 group-data-lanes/map:@xl:left-44">
          <FindBar
            input={searchInput}
            search={search}
            onSearch={setSearch}
            found={found}
            count={count + foundNotes.length}
            onStep={step}
            onClear={clear}
            onPickAll={lit && lit.size > 1 ? () => editor.selectScenes([...lit.keys()]) : undefined}
          />
          {children}
        </Panel>
        <Panel position="bottom-left" className="group-data-lanes/map:left-44 @max-xl:hidden">
          <Legend isLanes={lanes !== null} />
        </Panel>
        <Panel position="bottom-right">
          <Controls onFit={fit} onTidy={lanes ? null : tidy} onAddNote={lanes ? null : addNote} />
        </Panel>
      </ReactFlow>
    </div>
  );
}

function detailAt(zoom: number) {
  return zoom < overviewZoom ? "none" : zoom < farZoom ? "names" : "full";
}

function glide(): number {
  return window.matchMedia?.("(prefers-reduced-motion: reduce)").matches ? 0 : 250;
}

/** The last map with the same contents, if there is one. */
function useSteady<T extends ReadonlyMap<string, string> | null>(next: T): T {
  const [kept, setKept] = useState(next);
  const isSame =
    kept === next ||
    (kept && next && kept.size === next.size && [...next].every(([k, v]) => kept.get(k) === v));
  if (!isSame) setKept(next);
  return isSame ? kept : next;
}

function Legend({ isLanes }: { isLanes: boolean }) {
  const isUnproven = useAlerts((s) => s.unproven.size > 0);
  // The lanes need the room more.
  const [isOpen, setIsOpen] = useState(!isLanes);
  return (
    <div className="max-w-60 rounded-[3px] border border-line bg-paper text-[15px]">
      <button
        type="button"
        aria-expanded={isOpen}
        className="flex h-8 w-full items-center gap-1.5 rounded-[3px] pr-3 pl-2 font-medium hover:bg-field"
        onClick={() => setIsOpen(!isOpen)}
      >
        <Icon name={isOpen ? "down" : "up"} />
        Key
      </button>
      {isOpen && <KeyList isLanes={isLanes} isUnproven={isUnproven} />}
    </div>
  );
}

function KeyList({ isLanes, isUnproven }: { isLanes: boolean; isUnproven: boolean }) {
  return (
    <div className="px-3 pb-2">
      <ul>
        <Key className="bg-story">Main story</Key>
        <Key className="bg-quest">Side quest</Key>
        {isLanes && (
          <>
            <LineKey className="text-quest" dashes="5 3">Helps open it</LineKey>
            <LineKey className="text-muted" dashes="0.1 4">Helps close it for good</LineKey>
            <LineKey className="text-quest opacity-50">Matters to an ending</LineKey>
          </>
        )}
        <Key className="border-2 border-warning bg-paper">Link to decide</Key>
        <AlertKey kind="broken">Broken</AlertKey>
        <AlertKey kind="warning">Worth a look</AlertKey>
        {isUnproven && <AlertKey kind="unproven">Not proven</AlertKey>}
      </ul>
      <p className="mt-1.5 text-muted">
        {isLanes
          ? "Drag a scene to another lane to change its quest. Double-click a lane to add one."
          : "Drag from a dot to link scenes. Double-click to add one. Hold Shift and drag to pick several."}
      </p>
    </div>
  );
}

function AlertKey(props: { kind: "broken" | "warning" | "unproven"; children: ReactNode }) {
  return (
    <li className="flex items-center gap-2">
      <AlertIcon kind={props.kind} className="size-3" />
      {props.children}
    </li>
  );
}

function LineKey(props: { className: string; dashes?: string; children: ReactNode }) {
  return (
    <li className="flex items-center gap-2">
      <svg viewBox="0 0 12 12" className={`size-3 overflow-visible ${props.className}`} aria-hidden="true">
        <path
          d="M-1 6h14"
          stroke="currentColor"
          strokeWidth="2.5"
          strokeLinecap="round"
          strokeDasharray={props.dashes}
        />
      </svg>
      {props.children}
    </li>
  );
}

function Key({ className, children }: { className: string; children: ReactNode }) {
  return (
    <li className="flex items-center gap-2">
      <span className={`size-3 rounded-full ${className}`} />
      {children}
    </li>
  );
}

interface ControlsProps {
  onFit: () => void;
  onTidy: (() => void) | null;
  onAddNote: (() => void) | null;
}

function Controls({ onFit, onTidy, onAddNote }: ControlsProps) {
  const flow = useReactFlow();
  const { zoom } = useViewport();
  const button = "grid h-8 place-items-center px-2 font-medium hover:bg-field";
  return (
    <div
      role="group"
      aria-label="Map controls"
      className="flex divide-x divide-line rounded-[3px] border border-control bg-paper"
    >
      <button type="button" className={button} aria-label="Zoom out" title="Zoom out" onClick={() => void flow.zoomOut()}>
        <Icon name="minus" />
      </button>
      <span className="grid w-13 place-items-center text-[15px] tabular-nums">
        {Math.round(zoom * 100)}%
      </span>
      <button type="button" className={button} aria-label="Zoom in" title="Zoom in" onClick={() => void flow.zoomIn()}>
        <Icon name="plus" />
      </button>
      <button type="button" className={button} title="Show the whole story" onClick={onFit}>
        Fit
      </button>
      {onTidy && (
        <button type="button" className={button} title="Arrange every scene from left to right" onClick={onTidy}>
          Tidy
        </button>
      )}
      {onAddNote && (
        <button type="button" className={button} title="Write a note on the map, which only you see" onClick={onAddNote}>
          Add note
        </button>
      )}
    </div>
  );
}
