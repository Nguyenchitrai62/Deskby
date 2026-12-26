import assert from "node:assert/strict";
import { test } from "node:test";
import { EN } from "../../plugins/paseo-office/shared/en.ts";
import { parseRule, titleOf } from "../../plugins/paseo-office/shared/rule.ts";
import { setLocale, tr, trText } from "../../plugins/paseo-office/shared/text.ts";
import { keys } from "../tools/khoa-dich.mjs";

test("mọi chữ trong tiện ích đều có bản tiếng Anh", () => {
  assert.deepEqual(keys().filter((k) => !(k in EN)), []);
});

test("đổi ngôn ngữ là đổi chữ, kể cả câu server đã ghép sẵn tên", () => {
  setLocale("en-US");
  assert.equal(tr`Agent của ${"An"}`, "An's agent");
  assert.equal(trText("Trần Văn An đã vào phòng bằng link mời của Lê Văn Bình."), "Trần Văn An joined with Lê Văn Bình's invite.");
  assert.equal(trText("Agent của Lê Văn Bình đã vào phòng."), "Lê Văn Bình's agent joined.");
  assert.equal(trText("Hết quota Claude"), "Claude quota used up");
  assert.equal(trText("Tin của người dùng thì giữ nguyên"), "Tin của người dùng thì giữ nguyên");
  setLocale("vi-VN");
  assert.equal(tr`Agent của ${"An"}`, "Agent của An");
  assert.equal(trText("Hết quota Claude"), "Hết quota Claude");
});

test("lịch hiểu câu tiếng Anh, và không lẫn sang tiếng Việt", () => {
  assert.deepEqual(parseRule("Every morning at 8:30 check last night's training log and explain any error"), { type: "at", hour: 8, minute: 30, days: [] });
  assert.deepEqual(parseRule("Every 2 hours check that server web is still up"), { type: "every", minutes: 120 });
  assert.deepEqual(parseRule("Friday at 17:00 summarize this week's work"), { type: "at", hour: 17, minute: 0, days: [5] });
  assert.deepEqual(parseRule("weekdays at 9am send me the open issues"), { type: "at", hour: 9, minute: 0, days: [1, 2, 3, 4, 5] });
  assert.deepEqual(parseRule("every evening at 9 tidy up"), { type: "at", hour: 21, minute: 0, days: [] });
  assert.equal(parseRule("check the log from 8:30 this morning"), null);
  assert.equal(parseRule("fix the bug on page 12"), null);
  assert.deepEqual(parseRule("Mỗi sáng 8h30 xem log train đêm qua"), { type: "at", hour: 8, minute: 30, days: [] });
  assert.equal(titleOf("Every morning at 8:30 check the log"), "Check the log");
  assert.equal(titleOf("Friday at 17:00 summarize the week"), "Summarize the week");
});
