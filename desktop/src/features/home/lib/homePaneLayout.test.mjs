import assert from "node:assert/strict";
import test from "node:test";

import { getHomePaneLayout } from "./homePaneLayout.ts";

const wide = {
  hasAuxiliaryPane: false,
  homeWidthPx: 960,
  inboxListWidthPx: 360,
  isDrafts: false,
  isMessagesMode: true,
  isNarrow: false,
  isReminders: false,
  isSinglePanelAuxiliaryView: false,
  selectedDraft: false,
  selectedEvent: false,
  selectedReminder: false,
  threadPanelWidthPx: 360,
};

test("wide home hides the empty detail pane until something is selected", () => {
  const empty = getHomePaneLayout(wide);
  assert.equal(empty.showListPane, true);
  assert.equal(empty.showDetailPane, false);

  const selected = getHomePaneLayout({ ...wide, selectedEvent: true });
  assert.equal(selected.showListPane, true);
  assert.equal(selected.showDetailPane, true);
});

test("narrow home still swaps to a single detail pane when selected", () => {
  const layout = getHomePaneLayout({
    ...wide,
    homeWidthPx: 420,
    isNarrow: true,
    selectedEvent: true,
  });
  assert.equal(layout.showListPane, false);
  assert.equal(layout.showDetailPane, true);
  assert.equal(layout.isSinglePanelDetailView, true);
});
