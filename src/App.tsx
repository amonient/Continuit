import { useState } from "react";
import { Inspector } from "./components/Inspector";
import { MapPane } from "./components/MapPane";
import { StatusBar } from "./components/StatusBar";
import { TopBar } from "./components/TopBar";
import { WorldDrawer } from "./components/WorldDrawer";
import { useEngineStatus } from "./engine";
import { worldSections, type WorldSectionId } from "./world";

export function App() {
  const [sectionId, setSectionId] = useState<WorldSectionId>("story");
  const engine = useEngineStatus();
  const section = worldSections.find((s) => s.id === sectionId)!;

  return (
    <div className="grid h-full grid-cols-[208px_minmax(0,1fr)_300px] grid-rows-[60px_minmax(0,1fr)_34px] bg-white">
      <TopBar />
      <WorldDrawer selected={sectionId} onSelect={setSectionId} />
      <MapPane />
      <Inspector section={section} />
      <StatusBar engine={engine} />
    </div>
  );
}
