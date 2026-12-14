import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import DesktopLauncher from "./DesktopLauncher";
import LauncherApp from "./LauncherApp";

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  window.history.replaceState(null, "", "/");
});

describe("launcher media budget", () => {
  it("does not mount the desktop player on narrow screens", () => {
    const { container } = render(<DesktopLauncher />);
    expect(container).toBeEmptyDOMElement();
  });

  it("opens the requested project without waiting for any media", () => {
    window.history.replaceState(null, "", "/?project=blog");
    render(<LauncherApp />);
    expect(screen.getByRole("link", { name: "阅读博客" })).toHaveAttribute("href", "https://blog.sch-nie.com/");
    const video = screen.getByTestId("launcher-video");
    expect(video).toHaveAttribute("src", "/videos/blog.mp4");
    expect(screen.getByTestId("launcher-audio")).toHaveAttribute("src", "/audios/blog.mp3");
    fireEvent.canPlay(video);
    fireEvent.click(screen.getByRole("button", { name: "选择 WORLD" }));
    expect(screen.getAllByTestId("launcher-video")).toHaveLength(2);
    expect(video).toHaveAttribute("preload", "none");
    fireEvent.click(screen.getByRole("button", { name: "选择 BLOG" }));
    expect(video).toHaveClass("launcher-stage__media--active");
    expect(screen.getByRole("button", { name: "暂停" })).toBeEnabled();
  });

  it("keeps a single launch action and news panel after switching projects", () => {
    // Give Swiper a measurable cover in jsdom so it can initialize its slides.
    vi.spyOn(Element.prototype, "clientWidth", "get").mockReturnValue(260);
    render(<LauncherApp />);
    for (const code of ["BLOG", "ARK", "WORLD", "ZERO", "ARK"]) {
      fireEvent.click(screen.getByRole("button", { name: "选择 " + code }));
      expect(screen.queryAllByTestId("information-dock")).toHaveLength(code === "ARK" ? 1 : 0);
      expect(screen.getAllByRole("button", { name: /显示.*详情/ })).toHaveLength(1);
    }
  });

  it("skips video and audio on the static project and under reduced motion", () => {
    window.history.replaceState(null, "", "/?project=zero");
    const { container, unmount } = render(<LauncherApp />);
    expect(container.querySelector("audio,video")).toBeNull();
    unmount();
    window.history.replaceState(null, "", "/?project=world");
    const original = window.matchMedia;
    vi.spyOn(window, "matchMedia").mockImplementation(query => ({ ...original(query), matches: true }));
    const reduced = render(<LauncherApp />);
    expect(reduced.container.querySelector("audio,video")).toBeNull();
    expect(screen.getByRole("img", { name: "WORLD 背景" })).toBeVisible();
  });
});
