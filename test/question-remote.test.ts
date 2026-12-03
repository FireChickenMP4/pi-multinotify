import assert from "node:assert/strict";
import test from "node:test";
import {
  parseReplyOutcome,
  QuestionResponder,
  type RemoteQuestionOffer,
  type RemoteQuestionOutcome,
} from "../src/question-remote.ts";

function makeOffer(overrides: Partial<RemoteQuestionOffer> = {}) {
  const controller = new AbortController();
  const outcomes: RemoteQuestionOutcome[] = [];
  let claimed = 0;
  let settleResult = true;
  const offer: RemoteQuestionOffer = {
    version: 1,
    sessionId: "session-a",
    options: [{ label: "alpha" }, { label: "beta" }],
    multiSelect: false,
    allowFreeText: true,
    signal: controller.signal,
    claim: () => {
      claimed += 1;
      return (outcome) => {
        outcomes.push(outcome);
        return settleResult;
      };
    },
    ...overrides,
  };
  return {
    offer,
    outcomes,
    controller,
    claimed: () => claimed,
    rejectSettle: () => {
      settleResult = false;
    },
  };
}

test("parseReplyOutcome maps numeric replies to option indices", () => {
  const offer = { allowFreeText: true };
  assert.deepEqual(parseReplyOutcome("2", offer), { action: "answer", indices: [2] });
  assert.deepEqual(parseReplyOutcome(" 1, 3 ", offer), { action: "answer", indices: [1, 3] });
  assert.deepEqual(parseReplyOutcome("1，3", offer), { action: "answer", indices: [1, 3] });
  assert.deepEqual(parseReplyOutcome("1、3", offer), { action: "answer", indices: [1, 3] });
});

test("parseReplyOutcome boundary shapes fall to text or rejection", () => {
  const offer = { allowFreeText: true };
  assert.deepEqual(parseReplyOutcome("0", offer), { action: "answer", indices: [0] });
  assert.deepEqual(parseReplyOutcome("99", offer), { action: "answer", indices: [99] });
  assert.deepEqual(parseReplyOutcome("-1", offer), { action: "text", text: "-1" });
  assert.deepEqual(parseReplyOutcome("1 2", offer), { action: "text", text: "1 2" });
  assert.deepEqual(parseReplyOutcome("3.5", offer), { action: "text", text: "3.5" });
  assert.deepEqual(parseReplyOutcome("1,2x", offer), { action: "text", text: "1,2x" });
});

test("parseReplyOutcome reads option indices from the first non-empty line only", () => {
  const offer = { allowFreeText: true };
  assert.deepEqual(parseReplyOutcome("2\n\n---- 回复的原邮件 ----\n| 发件人 | pi |", offer), {
    action: "answer",
    indices: [2],
  });
  assert.deepEqual(parseReplyOutcome("1,3\n-- \nFeng", offer), { action: "answer", indices: [1, 3] });
  assert.deepEqual(parseReplyOutcome("选 2\n因为更合适", offer), { action: "text", text: "选 2\n因为更合适" });
});

test("parseReplyOutcome maps other text to a custom answer when allowed", () => {
  assert.deepEqual(parseReplyOutcome("选第二个吧", { allowFreeText: true }), {
    action: "text",
    text: "选第二个吧",
  });
  assert.equal(parseReplyOutcome("随便", { allowFreeText: false }), undefined);
  assert.equal(parseReplyOutcome("   ", { allowFreeText: true }), undefined);
});

test("responder claims an offer and settles a numeric reply", () => {
  const { offer, outcomes } = makeOffer();
  const responder = new QuestionResponder();
  responder.handleOffer(offer);
  assert.equal(responder.answer("session-a", "2"), true);
  assert.deepEqual(outcomes, [{ action: "answer", indices: [2] }]);
  assert.equal(responder.answer("session-a", "1"), false);
});

test("responder rejects batch and wrong-version offers", () => {
  const batch = makeOffer({ batch: { id: "b", index: 1, total: 2 } });
  const wrongVersion = makeOffer({ version: 2 });
  const responder = new QuestionResponder();
  responder.handleOffer(batch.offer);
  responder.handleOffer(wrongVersion.offer);
  assert.equal(batch.claimed(), 0);
  assert.equal(wrongVersion.claimed(), 0);
  assert.equal(responder.answer("session-a", "1"), false);
});

test("responder only holds one live offer at a time", () => {
  const first = makeOffer();
  const second = makeOffer();
  const responder = new QuestionResponder();
  responder.handleOffer(first.offer);
  responder.handleOffer(second.offer);
  assert.equal(second.claimed(), 0);
  first.controller.abort();
  responder.handleOffer(second.offer);
  assert.equal(second.claimed(), 1);
});

test("responder ignores replies for other sessions or without a pending offer", () => {
  const { offer, outcomes } = makeOffer();
  const responder = new QuestionResponder();
  assert.equal(responder.answer("session-a", "1"), false);
  responder.handleOffer(offer);
  assert.equal(responder.answer("session-b", "1"), false);
  assert.deepEqual(outcomes, []);
});

test("responder clears an aborted offer and falls back", () => {
  const { offer, controller, outcomes } = makeOffer();
  const responder = new QuestionResponder();
  responder.handleOffer(offer);
  controller.abort();
  assert.equal(responder.answer("session-a", "1"), false);
  assert.deepEqual(outcomes, []);
});

test("responder reports a refused settle so the caller can degrade", () => {
  const { offer, rejectSettle } = makeOffer();
  rejectSettle();
  const responder = new QuestionResponder();
  responder.handleOffer(offer);
  assert.equal(responder.answer("session-a", "99"), false);
});

test("responder does not claim offers while replies are disabled", () => {
  const { offer, claimed } = makeOffer();
  const responder = new QuestionResponder(() => false);
  responder.handleOffer(offer);
  assert.equal(claimed(), 0);
  assert.equal(responder.answer("session-a", "1"), false);
});

test("responder leaves a multi-select text reply to the fallback path", () => {
  const { offer, outcomes } = makeOffer({ multiSelect: true, allowFreeText: false });
  const responder = new QuestionResponder();
  responder.handleOffer(offer);
  assert.equal(responder.answer("session-a", "都选"), false);
  assert.equal(responder.answer("session-a", "1,2"), false);
  assert.deepEqual(outcomes, []);
  const second = makeOffer({ multiSelect: true, allowFreeText: false });
  responder.handleOffer(second.offer);
  assert.equal(responder.answer("session-a", "1,2"), true);
  assert.deepEqual(second.outcomes, [{ action: "answer", indices: [1, 2] }]);
});
