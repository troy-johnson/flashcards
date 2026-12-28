/** @vitest-environment jsdom */
import React from "react";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { createRoot, type Root } from "react-dom/client";
import { act } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import App from "../App";
import { consumeMagicLink, createStudent, getCurrentGuardian, getGuardianDiag, getStudent, getStudentProgress, listStudents, logout, signIn } from "../api/literacy";

vi.mock("../api/literacy", () => ({
  signIn: vi.fn(async () => ({})),
  consumeMagicLink: vi.fn(async () => undefined),
  listStudents: vi.fn(async () => ({ students: [{ id: "student1", display_name: "Ada", grade: "K", birth_month: null, prefs_json: {}, created_at: "now", archived_at: null }] })),
  createStudent: vi.fn(async () => ({ student: { id: "student2", display_name: "Ben", grade: "1", birth_month: null, prefs_json: {}, created_at: "now", archived_at: null } })),
  getStudent: vi.fn(async () => ({ student: { id: "student1", display_name: "Ada", grade: "K", birth_month: null, prefs_json: {}, created_at: "now", archived_at: null } })),
  getStudentProgress: vi.fn(async () => ({
    progress: { total_attempts: 0, correct: 0, skills: [] }
  })),
  getCurrentGuardian: vi.fn(async () => ({ guardian: { id: "g1", email: "g@example.com", display_name: null } })),
  getGuardianDiag: vi.fn(async () => ({
    guardian: { id: "g1", email: "g@example.com", display_name: null },
    summary: [],
    sessions: [],
    friction: [],
    exit_markers: { households: [], students: [] }
  })),
  logout: vi.fn(async () => undefined),
  startPractice: vi.fn(),
  scoreAttempt: vi.fn()
}));

const flush = () => new Promise((resolve) => setTimeout(resolve, 0));

describe("guardian and sign-in routes", () => {
  let container: HTMLDivElement;
  let root: Root;

  beforeEach(() => {
    container = document.createElement("div");
    document.body.appendChild(container);
    root = createRoot(container);
  });

  afterEach(() => {
    root.unmount();
    container.remove();
    vi.clearAllMocks();
  });

  it("uses a marker-independent disclosure layout", () => {
    const css = readFileSync(resolve(process.cwd(), "src/App.css"), "utf8");
    const block = css.match(/\.progress-skill-summary-grid\s*\{[^}]+\}/)?.[0] ?? "";

    expect(block).toContain("display: grid");
    expect(block).not.toContain("calc(100% - 1.5em)");
    expect(block).not.toContain("display: inline-grid");
  });

  it("keeps FR34 controls visibly focused for keyboard users", () => {
    const css = readFileSync(resolve(process.cwd(), "src/App.css"), "utf8");
    const focusBlock = css.match(/:where\([^}]+\):focus-visible\s*\{[^}]+\}/)?.[0] ?? "";

    expect(focusBlock).toContain(":focus-visible");
    expect(focusBlock).toContain("outline: 3px solid var(--color-bg-surface)");
    expect(focusBlock).toContain("outline-offset: 3px");
    expect(focusBlock).toContain("box-shadow: 0 0 0 6px var(--color-text-primary)");
  });

  it("requests a magic link from /signin", async () => {
    window.history.pushState({}, "", "/signin");
    await act(async () => root.render(<App />));

    await act(async () => {
      (container.querySelector("input[name=email]") as HTMLInputElement).value = "Guardian@Example.com";
      container.querySelector("input[name=email]")?.dispatchEvent(new Event("input", { bubbles: true }));
      container.querySelector("form")?.dispatchEvent(new Event("submit", { bubbles: true, cancelable: true }));
      await flush();
    });

    expect(signIn).toHaveBeenCalledWith("Guardian@Example.com");
    expect(container.textContent).toContain("Check your email");
  });

  it("renders guardian dashboard and owned student navigation", async () => {
    window.history.pushState({}, "", "/guardian");
    await act(async () => {
      root.render(<App />);
      await flush();
    });

    expect(listStudents).toHaveBeenCalled();
    expect(container.textContent).toContain("Add a student");
    expect(container.textContent).toContain("Ada");
    expect(container.querySelector('a[href="/guardian/student1"]')).not.toBeNull();
  });

  it("renders a branded semantic guardian shell with a controlled menu", async () => {
    window.history.pushState({}, "", "/guardian");
    await act(async () => {
      root.render(<App />);
      await flush();
    });

    const header = container.querySelector("header.guardian-header");
    const layout = container.querySelector(".guardian-layout");
    const brand = header?.querySelector('.guardian-brand[href="/guardian"]');
    const nav = header?.querySelector('nav[aria-label="Guardian navigation"]');
    const menuButton = header?.querySelector<HTMLButtonElement>("button.guardian-menu-button");
    const menuActions = header?.querySelector(".guardian-nav-actions");

    expect(layout?.querySelector(":scope > header")).toBe(header);
    expect(layout?.querySelector(":scope > main.page-shell")).not.toBeNull();
    expect(brand?.textContent).toBe("Reader's Way");
    expect(nav).not.toBeNull();
    expect(menuButton?.textContent).toBe("Menu");
    expect(menuButton?.getAttribute("aria-expanded")).toBe("false");
    expect(menuActions).not.toBeNull();

    await act(async () => menuButton?.click());

    expect(menuButton?.getAttribute("aria-expanded")).toBe("true");
    expect(document.activeElement).toBe(header?.querySelector('a[href="/guardian"]:not(.guardian-brand)'));
  });

  it("closes the guardian menu with Escape or a repeated toggle and restores Menu focus", async () => {
    window.history.pushState({}, "", "/guardian");
    await act(async () => {
      root.render(<App />);
      await flush();
    });
    const menuButton = container.querySelector<HTMLButtonElement>(".guardian-menu-button");

    await act(async () => menuButton?.click());
    await act(async () => document.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true })));
    expect(menuButton?.getAttribute("aria-expanded")).toBe("false");
    expect(document.activeElement).toBe(menuButton);

    await act(async () => menuButton?.click());
    await act(async () => menuButton?.click());
    expect(menuButton?.getAttribute("aria-expanded")).toBe("false");
    expect(document.activeElement).toBe(menuButton);
  });

  it("closes the guardian menu when an action is selected", async () => {
    window.history.pushState({}, "", "/guardian");
    await act(async () => {
      root.render(<App />);
      await flush();
    });
    const menuButton = container.querySelector<HTMLButtonElement>(".guardian-menu-button");
    const studentsLink = container.querySelector<HTMLAnchorElement>('.guardian-nav-actions a[href="/guardian"]');
    studentsLink?.addEventListener("click", (event) => event.preventDefault());

    await act(async () => menuButton?.click());
    await act(async () => studentsLink?.click());

    expect(menuButton?.getAttribute("aria-expanded")).toBe("false");
  });

  it("signs out from the guardian menu", async () => {
    window.history.pushState({}, "", "/guardian");
    await act(async () => {
      root.render(<App />);
      await flush();
    });

    await act(async () => {
      container.querySelector<HTMLFormElement>(".guardian-nav-actions form")?.dispatchEvent(
        new Event("submit", { bubbles: true, cancelable: true })
      );
      await flush();
    });

    expect(logout).toHaveBeenCalledOnce();
    expect(window.location.pathname).toBe("/");
  });

  it("shows operator navigation and dashboard links when operator_tools is true", async () => {
    (getCurrentGuardian as unknown as ReturnType<typeof vi.fn>).mockResolvedValueOnce({
      guardian: { id: "g1", email: "g@example.com", display_name: null },
      capabilities: { operator_tools: true }
    });
    window.history.pushState({}, "", "/guardian");

    await act(async () => {
      root.render(<App />);
      await flush();
    });

    expect(container.querySelectorAll('a[href="/guardian/diag"]')).toHaveLength(2);
    expect(container.querySelector('a[href="/guardian/audio-catalog"]')).not.toBeNull();
  });

  it("hides operator navigation and dashboard links when operator_tools is false", async () => {
    (getCurrentGuardian as unknown as ReturnType<typeof vi.fn>).mockResolvedValueOnce({
      guardian: { id: "g1", email: "g@example.com", display_name: null },
      capabilities: { operator_tools: false }
    });
    window.history.pushState({}, "", "/guardian");

    await act(async () => {
      root.render(<App />);
      await flush();
    });

    expect(container.querySelector('a[href="/guardian/diag"]')).toBeNull();
    expect(container.querySelector('a[href="/guardian/audio-catalog"]')).toBeNull();
  });

  it("hides operator navigation and dashboard links when capabilities are missing", async () => {
    (getCurrentGuardian as unknown as ReturnType<typeof vi.fn>).mockResolvedValueOnce({
      guardian: { id: "g1", email: "g@example.com", display_name: null }
    });
    window.history.pushState({}, "", "/guardian");

    await act(async () => {
      root.render(<App />);
      await flush();
    });

    expect(container.querySelector('a[href="/guardian/diag"]')).toBeNull();
    expect(container.querySelector('a[href="/guardian/audio-catalog"]')).toBeNull();
  });

  it("hides operator navigation and dashboard links when operator_tools is malformed", async () => {
    (getCurrentGuardian as unknown as ReturnType<typeof vi.fn>).mockResolvedValueOnce({
      guardian: { id: "g1", email: "g@example.com", display_name: null },
      capabilities: { operator_tools: "true" }
    });
    window.history.pushState({}, "", "/guardian");

    await act(async () => {
      root.render(<App />);
      await flush();
    });

    expect(container.querySelector('a[href="/guardian/diag"]')).toBeNull();
    expect(container.querySelector('a[href="/guardian/audio-catalog"]')).toBeNull();
  });

  it("surfaces completed-session exit markers by household and student", async () => {
    (getGuardianDiag as unknown as ReturnType<typeof vi.fn>).mockResolvedValueOnce({
      guardian: { id: "g1", email: "operator@example.com", display_name: null },
      summary: [],
      sessions: [],
      friction: [],
      exit_markers: {
        households: [{
          guardian_id: "g-family",
          guardian_email: "family@example.com",
          completed_sessions: 10,
          first_completed_at: "2026-07-01T12:00:00.000Z",
          last_completed_at: "2026-07-15T12:00:00.000Z"
        }],
        students: [{
          guardian_id: "g-family",
          guardian_email: "family@example.com",
          student_id: "student1",
          student_name: "Ada",
          completed_sessions: 10,
          first_completed_at: "2026-07-01T12:00:00.000Z",
          last_completed_at: "2026-07-15T12:00:00.000Z"
        }]
      }
    });
    window.history.pushState({}, "", "/guardian/diag");

    await act(async () => {
      root.render(<App />);
      await flush();
    });

    expect(container.textContent).toContain("Pilot exit markers");
    expect(container.textContent).toContain("family@example.com");
    expect(container.textContent).toContain("Ada");
    expect(container.textContent).toContain("10");
    expect(container.textContent).toContain("Jul 1, 2026");
    expect(container.textContent).toContain("Jul 15, 2026");
    const tables = container.querySelectorAll("table");
    expect(tables[1]?.textContent).toContain("family@example.com");
    expect(tables[1]?.textContent).not.toContain("g-family");
  });

  it("shows family-safe expandable progress without calling operator diagnostics", async () => {
    (getStudentProgress as unknown as ReturnType<typeof vi.fn>).mockResolvedValueOnce({
      progress: {
        total_attempts: 5,
        correct: 4,
        skills: [
          {
            skill_id: "heart_k_u1_batch_01",
            display_name: "Kindergarten heart words",
            guardian_description:
              "Reads common words with a part that does not follow the phonics patterns taught so far.",
            attempts: 2,
            correct: 2
          },
          {
            skill_id: "phonics_k_u1_cvc_blend_short_a",
            display_name: "Read short-a words",
            guardian_description:
              "Blends consonant-vowel-consonant words with short a, such as “sat” and “map.”",
            attempts: 3,
            correct: 2
          }
        ]
      }
    });
    window.history.pushState({}, "", "/guardian/student1");

    await act(async () => {
      root.render(<App />);
      await flush();
    });

    expect(getStudent).toHaveBeenCalledWith("student1");
    expect(getStudentProgress).toHaveBeenCalledWith("student1");
    expect(getGuardianDiag).not.toHaveBeenCalled();
    expect(container.textContent).toContain("4 of 5 correct (80%).");

    const disclosures = [...container.querySelectorAll<HTMLDetailsElement>("details.progress-skill-card")];
    expect(disclosures).toHaveLength(2);
    expect(disclosures[0]?.querySelector("summary")?.getAttribute("role")).toBeNull();
    expect(disclosures[0]?.getAttribute("aria-expanded")).toBeNull();
    const firstGrid = disclosures[0]?.querySelector(".progress-skill-summary-grid");
    expect(firstGrid?.querySelector(".progress-skill-name")?.textContent).toBe(
      "Kindergarten heart words"
    );
    expect(firstGrid?.querySelector(".progress-skill-score")?.textContent).toBe("2/2");
    expect(container.textContent).not.toContain("heart_k_u1_batch_01");
    expect(container.textContent).not.toContain("phonics_k_u1_cvc_blend_short_a");

    await act(async () => disclosures[0]?.querySelector("summary")?.click());
    expect(disclosures[0]?.open).toBe(true);
    expect(disclosures[0]?.querySelector(".progress-skill-description")?.textContent).toContain(
      "Reads common words"
    );
  });

  it("keeps empty progress distinct from a progress request failure", async () => {
    window.history.pushState({}, "", "/guardian/student1");
    await act(async () => {
      root.render(<App />);
      await flush();
    });
    expect(container.querySelector(".empty")?.textContent).toContain("No attempts yet");
    expect(container.querySelector('[role="alert"]')).toBeNull();

    (getStudentProgress as unknown as ReturnType<typeof vi.fn>).mockRejectedValueOnce(
      new Error("progress unavailable")
    );
    await act(async () => {
      window.history.pushState({}, "", "/guardian/student2");
      window.dispatchEvent(new PopStateEvent("popstate"));
      await flush();
    });

    expect(container.querySelector('[role="alert"]')?.textContent).toContain(
      "Could not load student progress"
    );
    expect(container.querySelector(".empty")).toBeNull();
  });

  it("renders K and 1st-grade siblings as separate selectable students", async () => {
    const siblings = [
      { id: "student_k", display_name: "Maya", grade: "K" as const, birth_month: null, prefs_json: {}, created_at: "now", archived_at: null },
      { id: "student_1", display_name: "Noah", grade: "1" as const, birth_month: null, prefs_json: {}, created_at: "now", archived_at: null }
    ];
    (listStudents as unknown as ReturnType<typeof vi.fn>).mockResolvedValueOnce({
      students: siblings
    });
    const findSibling = async (studentId: string) => {
      const student = siblings.find((candidate) => candidate.id === studentId);
      if (!student) throw new Error(`unexpected student ${studentId}`);
      return { student };
    };
    (getStudent as unknown as ReturnType<typeof vi.fn>)
      .mockImplementationOnce(findSibling)
      .mockImplementationOnce(findSibling);
    window.history.pushState({}, "", "/guardian");
    await act(async () => {
      root.render(<App />);
      await flush();
    });

    const rows = [...container.querySelectorAll(".card-list > li")];
    expect(rows.map((row) => row.querySelector("h2")?.textContent)).toEqual(["Maya", "Noah"]);
    expect(rows[0]?.textContent).toContain("Kindergarten");
    expect(rows[1]?.textContent).toContain("1st grade");
    // Practice is one tap from home, and each link says whose it is.
    const links = (row?: Element) => [...(row?.querySelectorAll("a") ?? [])].map((a) => [a.getAttribute("href"), a.getAttribute("aria-label")]);
    expect(links(rows[0])).toEqual([["/play/student_k", "Practice: Maya"], ["/guardian/student_k", "Progress: Maya"]]);
    expect(links(rows[1])).toEqual([["/play/student_1", "Practice: Noah"], ["/guardian/student_1", "Progress: Noah"]]);

    await act(async () => {
      window.history.pushState({}, "", "/guardian/student_k");
      window.dispatchEvent(new PopStateEvent("popstate"));
      await flush();
    });
    expect(getStudent).toHaveBeenCalledWith("student_k");
    expect(container.textContent).toContain("Maya's progress");
    expect(container.querySelector('a[href="/play/student_k"]')?.textContent).toBe("Start practice");

    await act(async () => {
      window.history.pushState({}, "", "/guardian/student_1");
      window.dispatchEvent(new PopStateEvent("popstate"));
      await flush();
    });
    expect(getStudent).toHaveBeenCalledWith("student_1");
    expect(container.textContent).toContain("Noah's progress");
    expect(container.querySelector('a[href="/play/student_1"]')?.textContent).toBe("Start practice");
  });

  it("has no empty settings page: the old address shows progress", async () => {
    window.history.pushState({}, "", "/guardian/student1/settings");
    await act(async () => {
      root.render(<App />);
      await flush();
    });
    expect(container.querySelector("h1")?.textContent).toBe("Ada's progress");
    expect(container.querySelector('a[href$="/settings"]')).toBeNull();
    expect(container.querySelector('a.back-link[href="/guardian"]')).not.toBeNull();
  });

  it("creates a student from /guardian/add-student", async () => {
    const createdStudent = { id: "student2", display_name: "Ben", grade: "1" as const, birth_month: null, prefs_json: {}, created_at: "now", archived_at: null };
    (listStudents as unknown as ReturnType<typeof vi.fn>).mockResolvedValueOnce({ students: [createdStudent] });
    window.history.pushState({}, "", "/guardian/add-student");
    await act(async () => root.render(<App />));

    await act(async () => {
      const nameInput = container.querySelector("input[name=display_name]") as HTMLInputElement;
      nameInput.value = "Ben";
      nameInput.dispatchEvent(new Event("input", { bubbles: true }));
      const gradeSelect = container.querySelector("select[name=grade]") as HTMLSelectElement;
      gradeSelect.value = "1";
      gradeSelect.dispatchEvent(new Event("change", { bubbles: true }));
      nameInput.closest("form")?.dispatchEvent(new Event("submit", { bubbles: true, cancelable: true }));
      await flush();
    });

    expect(createStudent).toHaveBeenCalledWith({ display_name: "Ben", grade: "1" });
    expect(window.location.pathname).toBe("/guardian");
    expect(container.textContent).toContain("Ben");
    expect(container.querySelector('[role="status"]')?.textContent).toContain("Ben was added");
  });

  it("renders centralized onboarding copy on the add-student route", async () => {
    window.history.pushState({}, "", "/guardian/add-student");
    await act(async () => root.render(<App />));

    expect(container.querySelector("h1")?.textContent).toBe("Add your child");
    expect(container.textContent).toContain("First name and grade. That’s all we need.");
  });

  it("stays on the add-student form when creation fails", async () => {
    (createStudent as unknown as ReturnType<typeof vi.fn>).mockRejectedValueOnce(new Error("request failed"));
    window.history.pushState({}, "", "/guardian/add-student");
    await act(async () => root.render(<App />));

    await act(async () => {
      const nameInput = container.querySelector("input[name=display_name]") as HTMLInputElement;
      nameInput.value = "Ben";
      nameInput.dispatchEvent(new Event("input", { bubbles: true }));
      nameInput.closest("form")?.dispatchEvent(new Event("submit", { bubbles: true, cancelable: true }));
      await flush();
    });

    expect(window.location.pathname).toBe("/guardian/add-student");
    expect(container.querySelector('[role="alert"]')?.textContent).toContain("Could not create student");
  });

  it("consumes a magic link from /auth/consume and navigates to /guardian", async () => {
    window.history.pushState({}, "", "/auth/consume?token=abc123");
    await act(async () => {
      root.render(<App />);
      await flush();
    });
    await act(async () => { await flush(); });

    expect(consumeMagicLink).toHaveBeenCalledWith("abc123");
    expect(window.location.pathname).toBe("/guardian");
  });

  it("shows an error on /auth/consume when the token is rejected", async () => {
    (consumeMagicLink as unknown as ReturnType<typeof vi.fn>).mockRejectedValueOnce(new Error("401"));
    window.history.pushState({}, "", "/auth/consume?token=bad");
    await act(async () => {
      root.render(<App />);
      await flush();
    });
    await act(async () => { await flush(); });

    expect(window.location.pathname).toBe("/auth/consume");
    expect(container.textContent).toContain("invalid or expired");
  });
});
