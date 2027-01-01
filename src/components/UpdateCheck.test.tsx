import { render, screen } from "@testing-library/react";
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

test("only asks when it is pressed, and leads to the new version", async () => {
  const fetch = github("v10.0.0");
  render(<App />);
  const user = userEvent.setup();
  const check = await screen.findByRole("button", { name: "Check for updates" });
  expect(fetch).not.toHaveBeenCalled();
  await user.click(check);
  expect(await screen.findByText("Version 10.0.0 is out.")).toBeTruthy();
  expect(fetch).toHaveBeenCalledTimes(1);
  await user.click(screen.getByRole("button", { name: "Open the download page" }));
  expect(desktop.asked).toEqual(["releases"]);
  desktop.failure = { kind: "other", message: "No browser.", files: [] };
  await user.click(screen.getByRole("button", { name: "Open the download page" }));
  expect(await screen.findByText(/is at github.com/)).toBeTruthy();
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
