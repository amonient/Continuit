import { act, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, expect, test, vi } from "vitest";
import { App } from "../App";
import { blank, desktop, show } from "../test/desktop";
import { newerThan } from "../updates";

afterEach(() => vi.unstubAllGlobals());

function github(tag_name: unknown, status = 200) {
  const fetch = vi.fn(async () => new Response(JSON.stringify({ tag_name }), { status }));
  vi.stubGlobal("fetch", fetch);
  return fetch;
}

test("compares versions by their numbers", async () => {
  const cases = [["v1.10.0", "1.9.9", "1.10.0"], ["v1.1.0", "1.1.0", null], ["v1.9.9", "2.0.0", null], ["2.0.0", "1.9.9", "2.0.0"], ["v1.1.1", "1.1.0", "1.1.1"]] as const;
  for (const [there, here, newer] of cases) {
    github(there);
    expect(await newerThan(here), `${there} for ${here}`).toBe(newer);
  }
  for (const odd of [undefined, 3, "nightly", "v1.2.0<b>"]) {
    github(odd);
    await expect(newerThan("1.0.0")).rejects.toThrow();
  }
});

test("only asks when it is pressed, and installs the new version", async () => {
  const fetch = github("v10.0.0");
  render(<App />);
  const user = userEvent.setup();
  const check = await screen.findByRole("button", { name: "Check for updates" });
  expect(fetch).not.toHaveBeenCalled();
  await user.click(check);
  expect(await screen.findByText("Version 10.0.0 is out.")).toBeTruthy();
  expect(fetch).toHaveBeenCalledTimes(1);

  let progress = (_: number) => {};
  const ends: ((done: boolean) => void)[] = [];
  const downloads = vi.fn((report: typeof progress) => {
    progress = report;
    return new Promise<boolean>((end) => ends.push(end));
  });
  desktop.update = downloads;
  await user.click(screen.getByRole("button", { name: "Update now" }));
  expect(downloads).not.toHaveBeenCalled();
  await user.click(screen.getByRole("button", { name: "Update and restart" }));
  await waitFor(() => expect(downloads).toHaveBeenCalledTimes(1));
  act(() => progress(45));
  expect(screen.getByText("Downloading… 45%")).toBeTruthy();
  expect(screen.queryByRole("button", { name: "Update and restart" })).toBeNull();
  act(() => progress(100));
  expect(screen.getByText("Installing…")).toBeTruthy();

  await user.click(screen.getByRole("button", { name: "Cancel" }));
  expect(desktop.asked).toEqual(["stop update"]);
  act(() => ends[0]!(false));
  expect(screen.queryByRole("dialog")).toBeNull();
});

test("an update that fails says why, and leads to the download page", async () => {
  github("v10.0.0");
  render(<App />);
  const user = userEvent.setup();
  await user.click(await screen.findByRole("button", { name: "Check for updates" }));
  await user.click(await screen.findByRole("button", { name: "Update now" }));
  let late = (_: number) => {};
  desktop.update = async (report) => {
    late = report;
    throw { kind: "other", message: "It is not genuine.", files: [] };
  };
  await user.click(screen.getByRole("button", { name: "Update and restart" }));
  expect((await screen.findByRole("alert")).textContent).toMatch(/^It is not genuine\.Nothing was changed\./);
  act(() => late(50));
  expect(screen.queryByText(/^Downloading/)).toBeNull();

  await user.click(screen.getByRole("button", { name: "Open the download page" }));
  expect(desktop.asked).toEqual(["releases"]);
  desktop.failure = { kind: "other", message: "No browser.", files: [] };
  await user.click(screen.getByRole("button", { name: "Open the download page" }));
  expect(await screen.findByText(/is github.com/)).toBeTruthy();
  await user.click(screen.getByRole("button", { name: "Close" }));
  expect(screen.queryByRole("dialog")).toBeNull();
  expect(desktop.asked).not.toContain("stop update");
});

test("says when this is the newest, or when it cannot tell", async () => {
  github("v9.9.9", 403);
  render(<App />);
  const user = userEvent.setup();
  await user.click(await screen.findByRole("button", { name: "Check for updates" }));
  expect(await screen.findByText(/^Could not find out/)).toBeTruthy();
  github("v9.9.9");
  await user.click(screen.getByRole("button", { name: "Check for updates" }));
  expect(await screen.findByText("This is the newest version.")).toBeTruthy();
});

test("stays out of the way of a story", async () => {
  show(blank);
  await screen.findByText("Story engine 9.9.9 ready");
  expect(screen.queryByRole("button", { name: "Check for updates" })).toBeNull();
});

test("says so when an update cannot be stopped any more", async () => {
  github("v10.0.0");
  render(<App />);
  const user = userEvent.setup();
  await user.click(await screen.findByRole("button", { name: "Check for updates" }));
  await user.click(await screen.findByRole("button", { name: "Update now" }));
  desktop.update = () => new Promise(() => {});
  await user.click(screen.getByRole("button", { name: "Update and restart" }));
  for (const fault of ["fails", "no answer"] as const) {
    desktop.faults["stop_update"] = fault;
    await user.click(await screen.findByRole("button", { name: "Cancel" }));
    expect((await screen.findByRole("alert")).textContent).toMatch(/^The update could not be stopped/);
    expect(screen.getByRole("dialog")).toHaveProperty("open", true);
  }
  desktop.faults = {};
  await user.click(screen.getByRole("button", { name: "Cancel" }));
  await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
});
