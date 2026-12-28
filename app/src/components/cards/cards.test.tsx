/** @vitest-environment jsdom */
import React, { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { DrillCard } from "./DrillCard";
import { splitHeartParts } from "./heartParts";
import type { PracticeCard } from "../../api/types";
import type { PlaybackController } from "../../audio/playback";

const flush = () => new Promise((resolve) => setTimeout(resolve, 0));

/** Each read of the clock moves one second, so taps are never inside the double-tap window. */
const useSlowTaps = () => {
  let now = 1_800_000_000_000;
  return vi.spyOn(Date, "now").mockImplementation(() => (now += 1000));
};

describe("DrillCard mode rendering (002i rw-qjk)", () => {
  let container: HTMLDivElement;
  let root: Root;

  beforeEach(() => {
    useSlowTaps();
    container = document.createElement("div");
    document.body.appendChild(container);
    root = createRoot(container);
  });

  afterEach(() => {
    root.unmount();
    container.remove();
    vi.restoreAllMocks();
  });

  const render = async (
    card: PracticeCard,
    onScore: (r: string) => void | Promise<void> = () => {},
    playback?: PlaybackController
  ) => {
    await act(async () => {
      root.render(<DrillCard card={card} onScore={onScore as never} playback={playback} />);
      await flush();
    });
  };

  it("tells the word style how many letters it must fit", async () => {
    const letters = () => container.querySelector<HTMLElement>(".card-word")?.style.getPropertyValue("--letters");
    await render({ skill_id: "phonics_1_u3_five_sounds", item_id: "w1", text: "shrimp", kind: "phonics" });
    expect(letters()).toBe("6");
    await render({ skill_id: "heart_1_u1_batch_01", item_id: "w2", text: "because", kind: "heart", irregular_parts: ["au"] });
    expect(letters()).toBe("7");
  });

  it("renders canonical PA instructions as distinct guardian and child regions", async () => {
    await render({
      skill_id: "pa_k_u1_blend_two_sound",
      item_id: "pa_k_u1_blend_at",
      text: "Blend /a/ and /t/.",
      kind: "pa",
      answer: "at",
      guardian_script: "Say, ‘/a/ /t/.’ Stretch /a/ slightly, then say /t/ right after it.",
      student_task: "Your child puts the sounds together and says the word."
    });

    const roleRegions = [...container.querySelectorAll(".pa-role-instruction")];
    expect(roleRegions).toHaveLength(2);
    expect(roleRegions[0]?.querySelector("h2")?.textContent).toBe("What you say");
    expect(roleRegions[0]?.querySelector("p")?.textContent).toBe(
      "Say, ‘/a/ /t/.’ Stretch /a/ slightly, then say /t/ right after it."
    );
    expect(roleRegions[1]?.querySelector("h2")?.textContent).toBe("What your child does");
    expect(roleRegions[1]?.querySelector("p")?.textContent).toBe(
      "Your child puts the sounds together and says the word."
    );
    expect(container.querySelector(".guardian-answer")?.textContent).toBe("Listen for: at");
    expect(container.textContent).not.toContain("Blend /a/ and /t/.");
    expect([...container.querySelectorAll<HTMLButtonElement>(".tap-controls button")].map((button) => button.textContent)).toEqual([
      "Correct",
      "Try again",
      "Skip"
    ]);
  });

  it("keeps the legacy PA prompt and answer experience when role instructions are absent", async () => {
    await render({
      skill_id: "pa_k_u1_blend_two_sound",
      item_id: "pa_k_u1_blend_at",
      text: "Blend /a/ and /t/.",
      kind: "pa",
      answer: "at"
    });
    expect(container.querySelector(".card-task")?.textContent).toBe("Listen and say it");
    expect(container.textContent).toContain("Blend /a/ and /t/.");
    const note = container.querySelector(".guardian-answer");
    expect(note?.textContent).toContain("at");
  });

  it("renders a heart word with irregular parts visually distinct", async () => {
    await render({
      skill_id: "heart_k_u1_batch_01",
      item_id: "heart_k_u1_said",
      text: "said",
      kind: "heart",
      regular_parts: ["s", "d"],
      irregular_parts: ["ai"]
    });
    expect(container.querySelector(".card-task")?.textContent).toBe("Read this heart word");
    const hearts = [...container.querySelectorAll(".heart-part")];
    expect(hearts.map((el) => el.textContent)).toEqual(["ai"]);
    // Color is never the only sign: a heart marks the part too.
    expect(hearts[0]?.querySelector("svg[aria-hidden=true]")).not.toBeNull();
    // The whole word still reads in order.
    expect(container.querySelector(".card-word")?.textContent).toBe("said");
  });

  it("renders as as a heart word with only its irregular s highlighted", async () => {
    await render({
      skill_id: "heart_k_u1_batch_01",
      item_id: "heart_k_u1_as",
      text: "as",
      kind: "heart",
      regular_parts: ["a"],
      irregular_parts: ["s"]
    });

    expect(container.querySelector(".card-task")?.textContent).toBe("Read this heart word");
    expect(container.querySelector(".card-word")?.textContent).toBe("as");
    expect(
      [...container.querySelectorAll(".heart-part")].map((element) => element.textContent)
    ).toEqual(["s"]);
  });

  it("renders the full word when irregular_parts is missing or empty (codex review finding 3 refutation lock)", async () => {
    await render({
      skill_id: "heart_k_u1_batch_01",
      item_id: "heart_k_u1_the",
      text: "the",
      kind: "heart"
    });
    expect(container.querySelector(".card-word")?.textContent).toBe("the");
  });

  it("falls back to plain text when heart parts do not match the word (bad content never crashes a drill)", async () => {
    await render({
      skill_id: "heart_k_u1_batch_01",
      item_id: "heart_k_u1_said",
      text: "said",
      kind: "heart",
      irregular_parts: ["zz"]
    });
    expect(container.querySelector(".card-word")?.textContent).toBe("said");
    expect(container.querySelector(".heart-part")).toBeNull();
  });

  it("renders a fluency card with sentence copy and sentence sizing", async () => {
    await render({
      skill_id: "fluency_k_u1_cvc_sentences",
      item_id: "fluency_k_u1_sam_sat",
      text: "Sam sat.",
      kind: "fluency"
    });
    expect(container.querySelector(".card-task")?.textContent).toBe("Read this sentence");
    expect(container.querySelector(".card-sentence")?.textContent).toBe("Sam sat.");
  });

  it("renders a card without kind as a phonics card (legacy plan_json / localStorage)", async () => {
    await render({ skill_id: "phonics_k_u1_short_a", item_id: "mat", text: "mat" });
    expect(container.querySelector(".card-task")?.textContent).toBe("Read this word");
    expect(container.querySelector(".card-word")?.textContent).toBe("mat");
  });

  it("lets the guardian hear a phonics word using its pronunciation override", async () => {
    const playback: PlaybackController = {
      play: vi.fn(async () => ({ status: "completed" as const })),
      cancel: vi.fn()
    };
    await render(
      {
        skill_id: "phonics_k_u1_short_a",
        item_id: "read",
        text: "read",
        speech_text: "red",
        kind: "phonics"
      },
      () => {},
      playback
    );

    const hear = container.querySelector<HTMLButtonElement>('button[aria-label="Hear this word"]')!;
    expect(hear).not.toBeNull();
    await act(async () => {
      hear.click();
      await flush();
    });
    expect(playback.play).toHaveBeenCalledWith({ kind: "tts", text: "red" });
  });

  it("offers whole-item TTS for heart words and fluency sentences", async () => {
    const playback: PlaybackController = {
      play: vi.fn(async () => ({ status: "completed" as const })),
      cancel: vi.fn()
    };
    await render(
      { skill_id: "heart_k", item_id: "said", text: "said", kind: "heart", irregular_parts: ["ai"] },
      () => {},
      playback
    );
    const wordButton = container.querySelector<HTMLButtonElement>('button[aria-label="Hear this word"]')!;
    await act(async () => {
      wordButton.click();
      await flush();
    });
    expect(playback.play).toHaveBeenLastCalledWith({ kind: "tts", text: "said" });

    await render(
      { skill_id: "fluency_k", item_id: "sam-sat", text: "Sam sat.", kind: "fluency" },
      () => {},
      playback
    );
    const sentenceButton = container.querySelector<HTMLButtonElement>('button[aria-label="Hear this sentence"]')!;
    await act(async () => {
      sentenceButton.click();
      await flush();
    });
    expect(playback.play).toHaveBeenLastCalledWith({ kind: "tts", text: "Sam sat." });
  });

  it("shows a playback failure without disabling guardian scoring", async () => {
    const playback: PlaybackController = {
      play: vi.fn(async () => ({ status: "failed" as const, reason: "voice failed" })),
      cancel: vi.fn()
    };
    await render(
      { skill_id: "phonics_k", item_id: "mat", text: "mat", kind: "phonics" },
      () => {},
      playback
    );
    await act(async () => {
      container.querySelector<HTMLButtonElement>('button[aria-label="Hear this word"]')!.click();
      await flush();
    });

    expect(container.querySelector('[role="alert"]')?.textContent).toContain("Could not play");
    expect(
      [...container.querySelectorAll<HTMLButtonElement>(".tap-controls button")].every((button) => !button.disabled)
    ).toBe(true);
  });

  it("ignores a stale playback failure after advancing to a new card", async () => {
    let settleFirst:
      | ((result: Awaited<ReturnType<PlaybackController["play"]>>) => void)
      | undefined;
    let settleSecond:
      | ((result: Awaited<ReturnType<PlaybackController["play"]>>) => void)
      | undefined;
    const playback: PlaybackController = {
      play: vi
        .fn()
        .mockImplementationOnce(
          () =>
            new Promise((resolve) => {
              settleFirst = resolve;
            })
        )
        .mockImplementationOnce(
          () =>
            new Promise((resolve) => {
              settleSecond = resolve;
            })
        ),
      cancel: vi.fn()
    };

    await render(
      { skill_id: "phonics_k", item_id: "mat", text: "mat", kind: "phonics" },
      () => {},
      playback
    );
    await act(async () => {
      container.querySelector<HTMLButtonElement>('button[aria-label="Hear this word"]')!.click();
      await flush();
    });

    await render(
      { skill_id: "phonics_k", item_id: "sat", text: "sat", kind: "phonics" },
      () => {},
      playback
    );
    await act(async () => {
      container.querySelector<HTMLButtonElement>('button[aria-label="Hear this word"]')!.click();
      await flush();
    });

    await act(async () => {
      settleFirst?.({ status: "failed", reason: "old card failed" });
      await flush();
    });
    expect(container.querySelector('[role="alert"]')).toBeNull();
    expect(
      container.querySelector<HTMLButtonElement>('button[aria-label="Hear this word"]')?.ariaBusy
    ).toBe("true");

    await act(async () => {
      settleSecond?.({ status: "completed" });
      await flush();
    });
  });

  it("cancels playback when the audio control unmounts", async () => {
    const playback: PlaybackController = {
      play: vi.fn(
        () => new Promise<Awaited<ReturnType<PlaybackController["play"]>>>(() => {})
      ),
      cancel: vi.fn()
    };
    await render(
      { skill_id: "phonics_k", item_id: "mat", text: "mat", kind: "phonics" },
      () => {},
      playback
    );
    await act(async () => {
      container.querySelector<HTMLButtonElement>('button[aria-label="Hear this word"]')!.click();
      root.render(
        <DrillCard
          card={{ skill_id: "pa_k", item_id: "blend", text: "Blend.", kind: "pa" }}
          onScore={() => {}}
          playback={playback}
        />
      );
      await flush();
    });

    expect(playback.cancel).toHaveBeenCalled();
  });

  it("fires onScore once per card and re-enables on rejection, on every mode", async () => {
    const onScore = vi.fn(async () => {});
    await render(
      { skill_id: "fluency_k_u1_cvc_sentences", item_id: "f1", text: "Sam sat.", kind: "fluency" },
      onScore
    );
    const correct = container.querySelector<HTMLButtonElement>('button[data-result="correct"]')!;
    await act(async () => {
      correct.click();
      correct.click();
      await flush();
    });
    expect(onScore).toHaveBeenCalledTimes(1);

    const rejecting = vi.fn(async () => {
      throw new Error("save failed");
    });
    await render({ skill_id: "pa_k", item_id: "p1", text: "Blend.", kind: "pa", answer: "at" }, rejecting);
    const btn = container.querySelector<HTMLButtonElement>('button[data-result="correct"]')!;
    await act(async () => {
      btn.click();
      await flush();
    });
    expect(btn.disabled).toBe(false); // scored state reset so the guardian can retry
  });
});

describe("second try and word chain (spec 007)", () => {
  let container: HTMLDivElement;
  let root: Root;

  beforeEach(() => {
    useSlowTaps();
    container = document.createElement("div");
    document.body.appendChild(container);
    root = createRoot(container);
  });

  afterEach(async () => {
    await act(async () => root.unmount());
    container.remove();
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  const makePlayback = (): PlaybackController => ({
    play: vi.fn(async () => ({ status: "completed" as const })),
    cancel: vi.fn()
  });
  const button = (name: string) =>
    [...container.querySelectorAll<HTMLButtonElement>("button")].find(
      (b) => b.textContent === name || b.getAttribute("aria-label") === name
    );
  const click = async (name: string) => {
    await act(async () => {
      button(name)!.click();
      await Promise.resolve();
    });
  };
  const render = async (card: PracticeCard, onScore: (r: string) => void | Promise<void>, playback = makePlayback()) => {
    await act(async () => {
      root.render(<DrillCard card={card} onScore={onScore as never} playback={playback} />);
    });
    return playback;
  };

  const chainCard: PracticeCard = {
    skill_id: "pa_k_u1_blend_two_sound",
    item_id: "chain",
    text: "Build words: at, am, Sam.",
    kind: "pa",
    answer: "at, am, Sam",
    chain: [
      { text: "at", say: "aaat", sound_ids: ["sound_short_a", "sound_t"] },
      { text: "am", say: "aaammm", sound_ids: ["sound_short_a", "sound_m"] },
      { text: "Sam", say: "sssaaammm", sound_ids: ["sound_s", "sound_short_a", "sound_m"] }
    ]
  };
  const word = () => [...container.querySelectorAll(".chain-tile")].map((t) => t.textContent).join("");

  it("puts an icon beside every answer label, on word cards and word chains", async () => {
    const iconless = () => [...container.querySelectorAll(".tap-controls button")].filter((b) => !b.querySelector("svg[aria-hidden=true]")).map((b) => b.textContent);
    await render({ skill_id: "phonics_k", item_id: "mat", text: "mat", kind: "phonics" }, vi.fn());
    expect(iconless()).toEqual([]);
    await click("Try again");
    expect(iconless()).toEqual([]);
    await render(chainCard, vi.fn());
    expect(iconless()).toEqual([]);
  });

  it("Try again plays the word and keeps the card; the second answer is the one saved", async () => {
    const onScore = vi.fn();
    const playback = await render({ skill_id: "phonics_k", item_id: "mat", text: "mat", kind: "phonics" }, onScore);
    await click("Try again");
    expect(onScore).not.toHaveBeenCalled();
    expect(playback.play).toHaveBeenCalledWith({ kind: "tts", text: "mat" });
    expect(button("Try again")).toBeUndefined();
    await click("Not yet");
    expect(onScore.mock.calls).toEqual([["incorrect", true]]);
  });

  it("marks an answer as helped after Try again or Hear, and as unhelped otherwise", async () => {
    const card = (item_id: string): PracticeCard => ({ skill_id: "phonics_k", item_id, text: item_id, kind: "phonics" });
    const onScore = vi.fn();
    await render(card("mat"), onScore);
    await click("Correct");
    await render(card("sat"), onScore);
    await click("Try again");
    await click("Correct");
    await render(card("map"), onScore);
    await click("Hear this word");
    await click("Correct");
    expect(onScore.mock.calls).toEqual([["correct", false], ["correct", true], ["correct", true]]);
  });

  it("does not mark an answer as helped when the word could not be played", async () => {
    const onScore = vi.fn();
    const playback: PlaybackController = { play: vi.fn(async () => ({ status: "failed" as const, reason: "no voice" })), cancel: vi.fn() };
    await render({ skill_id: "phonics_k", item_id: "mat", text: "mat", kind: "phonics" }, onScore, playback);
    await click("Hear this word");
    await click("Correct");
    expect(onScore.mock.calls).toEqual([["correct", false]]);
  });

  it("ignores the second tap of a double tap, on Try again and on a card that just appeared", async () => {
    vi.restoreAllMocks(); // real clock: the taps below land together
    const onScore = vi.fn();
    await render({ skill_id: "phonics_k", item_id: "mat", text: "mat", kind: "phonics" }, onScore);
    await click("Correct");
    expect(onScore).not.toHaveBeenCalled();
    await act(async () => { await new Promise((resolve) => setTimeout(resolve, 450)); });
    await click("Try again");
    await click("Not yet");
    expect(onScore).not.toHaveBeenCalled();
    await act(async () => { await new Promise((resolve) => setTimeout(resolve, 450)); });
    await click("Not yet");
    expect(onScore.mock.calls).toEqual([["incorrect", true]]);
  });

  it("resets the second try when the next card arrives", async () => {
    await render({ skill_id: "phonics_k", item_id: "mat", text: "mat", kind: "phonics" }, vi.fn());
    await click("Try again");
    await render({ skill_id: "phonics_k", item_id: "sat", text: "sat", kind: "phonics" }, vi.fn());
    expect(button("Try again")).toBeDefined();
  });

  it("walks the chain, marks the new letter, and saves one result at the end", async () => {
    const onScore = vi.fn();
    await render(chainCard, onScore);
    expect(word()).toBe("at");
    await click("Read it");
    expect(word()).toBe("am");
    expect([...container.querySelectorAll(".chain-tile.is-new")].map((t) => t.textContent)).toEqual(["m"]);
    await click("Read it");
    expect([...container.querySelectorAll(".chain-tile.is-new")].map((t) => t.textContent)).toEqual(["S"]);
    expect(onScore).not.toHaveBeenCalled();
    await click("Read it");
    expect(onScore.mock.calls).toEqual([["correct"]]);
  });

  it("tells the adult what to say, and needing help on two words saves a miss", async () => {
    const onScore = vi.fn();
    await render(chainCard, onScore);
    await click("Show how");
    expect(container.textContent).toContain("“aaat, at”");
    await click("Show how"); // asking twice for one word still counts as one
    await click("Read it");
    await click("Show how");
    await click("Read it");
    await click("Read it");
    expect(onScore.mock.calls).toEqual([["incorrect"]]);
  });

  it("still saves correct when only one word needed help", async () => {
    const onScore = vi.fn();
    await render(chainCard, onScore);
    await click("Show how");
    for (let i = 0; i < 3; i++) await click("Read it");
    expect(onScore.mock.calls).toEqual([["correct"]]);
  });

  it("skips the whole activity, and a failed save can be retried", async () => {
    const onScore = vi.fn().mockRejectedValueOnce(new Error("offline")).mockResolvedValue(undefined);
    await render(chainCard, onScore);
    await click("Skip this activity");
    await act(async () => { await flush(); });
    await click("Skip this activity");
    expect(onScore).toHaveBeenCalledTimes(2);
    expect(onScore).toHaveBeenLastCalledWith("skipped");
  });

  it("plays letter sounds on tap and during Show how only when the server sent them", async () => {
    const silent = await render(chainCard, vi.fn());
    expect(button("Hear the sound for a")).toBeUndefined();
    await click("Show how");
    expect(silent.play).not.toHaveBeenCalled();

    vi.useFakeTimers();
    const playback = await render(
      { ...chainCard, item_id: "chain2", letter_sounds: { a: "/audio/generated/a.m4a", t: "/audio/generated/t.m4a" } },
      vi.fn()
    );
    await click("Hear the sound for t");
    expect(playback.play).toHaveBeenLastCalledWith({ kind: "recorded", src: "/audio/generated/t.m4a" });
    await click("Show how");
    expect(playback.play).toHaveBeenLastCalledWith({ kind: "recorded", src: "/audio/generated/a.m4a" });
    await act(async () => { vi.advanceTimersByTime(800); });
    expect(playback.play).toHaveBeenLastCalledWith({ kind: "recorded", src: "/audio/generated/t.m4a" });
    const calls = (playback.play as ReturnType<typeof vi.fn>).mock.calls.length;
    await click("Read it");
    await act(async () => { vi.advanceTimersByTime(5000); });
    expect((playback.play as ReturnType<typeof vi.fn>).mock.calls.length).toBe(calls); // moving on stops the demo
  });
});

describe("splitHeartParts", () => {
  it("splits interleaved regular/irregular segments left to right", () => {
    expect(splitHeartParts("said", ["ai"])).toEqual([
      { text: "s", heart: false },
      { text: "ai", heart: true },
      { text: "d", heart: false }
    ]);
  });

  it("handles a trailing irregular part", () => {
    expect(splitHeartParts("the", ["e"])).toEqual([
      { text: "th", heart: false },
      { text: "e", heart: true }
    ]);
  });

  it("returns null when a part cannot be matched", () => {
    expect(splitHeartParts("said", ["zz"])).toBeNull();
  });
});
