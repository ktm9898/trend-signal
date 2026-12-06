/**
 * Google Apps Script - Trend Signal (지수 전용 추세추종 시그널 시스템)
 * Repository: ktm9898/trend-signal
 *
 * [배포 및 자동화 설정 가이드]
 * 1. 새 구글 스프레드시트 생성 -> [확장 프로그램] -> [Apps Script]에 본 코드 붙여넣기
 * 2. [프로젝트 설정] -> [스크립트 속성]에 아래 속성 추가:
 *    - GITHUB_TOKEN : GitHub Personal Access Token (repo, workflow 권한)
 *    - AUTH_PIN     : (선택) 웹앱 저장/기록 시 검증할 보안 PIN
 * 3. 상단 함수 선택에서 `setupSheets` 실행 -> 4개 시트 탭 자동 생성
 * 4. 상단 함수 선택에서 `setupDailyTrigger` 실행
 *    -> 매일 오전 06:45 KST(미국 장 마감 후)에 GitHub Actions(update_data.yml) 자동 호출
 * 5. 우측 상단 [배포] -> [새 배포] -> 유형: 웹 앱 -> 액세스 권한: "모든 사용자" -> 배포 URL 복사
 *    -> Trend Signal 웹앱 상단 [클라우드 설정]에 URL 입력!
 */

const GITHUB_OWNER = "ktm9898";
const GITHUB_REPO = "trend-signal";
const WORKFLOW_FILE = "update_data.yml";

function setupSheets() {
  const ss = SpreadsheetApp.getActiveSpreadsheet();

  // 1. 전략 슬롯 시트 (TREND_Strategy_Slots)
  let slots = ss.getSheetByName("TREND_Strategy_Slots");
  if (!slots) {
    slots = ss.insertSheet("TREND_Strategy_Slots");
    slots.getRange("A1:F1").setValues([["SlotID", "IsActive", "Name", "Memo", "ConfigJSON", "UpdatedAt"]]);
    slots.getRange("A1:F1").setFontWeight("bold").setBackground("#ccfbf1");
  }

  // 2. 실전 매매 일지 시트 (TREND_Trade_Journal)
  let journal = ss.getSheetByName("TREND_Trade_Journal");
  if (!journal) {
    journal = ss.insertSheet("TREND_Trade_Journal");
    journal.getRange("A1:G1").setValues([["Date", "Ticker", "Side", "Price", "StopPrice", "Memo", "LoggedAt"]]);
    journal.getRange("A1:G1").setFontWeight("bold").setBackground("#dbeafe");
  }

  // 3. 실행 및 트리거 로그 시트 (Execution_Logs)
  let logs = ss.getSheetByName("Execution_Logs");
  if (!logs) {
    logs = ss.insertSheet("Execution_Logs");
    logs.getRange("A1:C1").setValues([["Timestamp", "Status", "Message"]]);
    logs.getRange("A1:C1").setFontWeight("bold").setBackground("#e0e7ff");
  }

  logExecution("SETUP", "Trend Signal 시트 초기화 완료");
}

function setupDailyTrigger() {
  // 기존 트리거 중복 제거
  const triggers = ScriptApp.getProjectTriggers();
  triggers.forEach((t) => {
    if (t.getHandlerFunction() === "triggerGitHubDataUpdate") {
      ScriptApp.deleteTrigger(t);
    }
  });

  // 매일 오전 06:45 KST 실행 (미국 장 마감 및 한국 장 시작 전)
  ScriptApp.newTrigger("triggerGitHubDataUpdate")
    .timeBased()
    .everyDays(1)
    .atHour(6)
    .nearMinute(45)
    .create();

  logExecution("TRIGGER", "매일 06:45 KST GitHub Actions 자동 갱신 트리거 등록 완료");
}

function triggerGitHubDataUpdate() {
  const token = PropertiesService.getScriptProperties().getProperty("GITHUB_TOKEN");
  if (!token) {
    logExecution("ERROR", "GITHUB_TOKEN 스크립트 속성이 설정되지 않았습니다.");
    return;
  }

  const url = `https://api.github.com/repos/${GITHUB_OWNER}/${GITHUB_REPO}/actions/workflows/${WORKFLOW_FILE}/dispatches`;
  const options = {
    method: "post",
    headers: {
      Authorization: `Bearer ${token}`,
      Accept: "application/vnd.github+json",
      "X-GitHub-Api-Version": "2022-11-28",
    },
    contentType: "application/json",
    payload: JSON.stringify({ ref: "main" }),
    muteHttpExceptions: true,
  };

  try {
    const resp = UrlFetchApp.fetch(url, options);
    const code = resp.getResponseCode();
    if (code === 204) {
      logExecution("OK", "GitHub Actions (update_data.yml) 원격 실행 성공");
    } else {
      logExecution("ERROR", `GitHub API 오류 (${code}): ${resp.getContentText()}`);
    }
  } catch (e) {
    logExecution("ERROR", `GitHub 호출 예외: ${e.message}`);
  }
}

function doGet(e) {
  const action = (e && e.parameter && e.parameter.action) || "get_all";
  try {
    if (action === "set_start_date") {
      const dateVal = String((e && e.parameter && e.parameter.date) || "").trim();
      if (dateVal) {
        PropertiesService.getScriptProperties().setProperty("INVEST_START_DATE", dateVal);
      }
      return jsonResponse({ status: "ok", investStartDate: dateVal });
    }
    if (action === "get_slots") {
      return jsonResponse({ status: "ok", slots: readSlots() });
    }
    if (action === "get_journal") {
      return jsonResponse({ status: "ok", journal: readJournal() });
    }
    const slots = readSlots();
    const activeSlot = slots.find((s) => s.isActive) || slots[0] || null;
    const investStartDate = PropertiesService.getScriptProperties().getProperty("INVEST_START_DATE") || "";
    return jsonResponse({
      status: "ok",
      slots,
      activeSlot,
      investStartDate,
      journal: readJournal(),
    });
  } catch (err) {
    return jsonResponse({ status: "error", message: err.message });
  }
}

function doPost(e) {
  try {
    const body = JSON.parse(e.postData.contents || "{}");
    const expectedPin = PropertiesService.getScriptProperties().getProperty("AUTH_PIN");
    if (expectedPin && String(body.pin || "") !== String(expectedPin)) {
      return jsonResponse({ status: "error", message: "보안 PIN이 일치하지 않습니다." });
    }

    if (body.action === "set_start_date") {
      const dateVal = String(body.date || "").trim();
      if (dateVal) {
        PropertiesService.getScriptProperties().setProperty("INVEST_START_DATE", dateVal);
      }
      return jsonResponse({ status: "ok", investStartDate: dateVal });
    }
    if (body.action === "save_slot") {
      saveSlotRow(body);
      return jsonResponse({ status: "ok", message: "슬롯 저장 완료" });
    }
    if (body.action === "log_trade") {
      appendJournalRow(body);
      return jsonResponse({ status: "ok", message: "매매 일지 기록 완료" });
    }
    return jsonResponse({ status: "error", message: "알 수 없는 action입니다." });
  } catch (err) {
    return jsonResponse({ status: "error", message: err.message });
  }
}

function readSlots() {
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  const sheet = ss.getSheetByName("TREND_Strategy_Slots");
  if (!sheet || sheet.getLastRow() <= 1) return [];
  const rows = sheet.getRange(2, 1, sheet.getLastRow() - 1, 6).getValues();
  const out = [];
  rows.forEach((r) => {
    if (!r[0]) return;
    let cfg = null;
    try { cfg = JSON.parse(r[4]); } catch (e) {}
    out.push({
      slotId: Number(r[0]),
      isActive: r[1] === true || String(r[1]).toUpperCase() === "TRUE",
      name: String(r[2] || ""),
      memo: String(r[3] || ""),
      config: cfg,
      updatedAt: String(r[5] || ""),
    });
  });
  return out.sort((a, b) => a.slotId - b.slotId);
}

function saveSlotRow(body) {
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  const sheet = ss.getSheetByName("TREND_Strategy_Slots") || ss.insertSheet("TREND_Strategy_Slots");
  const slotId = Number(body.slotId) || 1;
  const isActive = !!body.isActive;
  const nowStr = Utilities.formatDate(new Date(), "Asia/Seoul", "yyyy-MM-dd HH:mm:ss");
  const rowVals = [slotId, isActive, body.name || `슬롯 ${slotId}`, body.memo || "", JSON.stringify(body.config || {}), nowStr];

  const lastRow = sheet.getLastRow();
  let targetRow = -1;
  if (lastRow > 1) {
    const data = sheet.getRange(2, 1, lastRow - 1, 2).getValues();
    for (let i = 0; i < data.length; i++) {
      if (isActive) sheet.getRange(i + 2, 2).setValue(false);
      if (Number(data[i][0]) === slotId) targetRow = i + 2;
    }
  }
  if (targetRow > 0) {
    sheet.getRange(targetRow, 1, 1, 6).setValues([rowVals]);
  } else {
    sheet.appendRow(rowVals);
  }
}

function readJournal() {
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  const sheet = ss.getSheetByName("TREND_Trade_Journal");
  if (!sheet || sheet.getLastRow() <= 1) return [];
  const rows = sheet.getRange(2, 1, sheet.getLastRow() - 1, 7).getValues();
  return rows.reverse().slice(0, 100).map((r) => ({
    date: String(r[0] || ""),
    ticker: String(r[1] || ""),
    side: String(r[2] || ""),
    price: Number(r[3]) || 0,
    stopPrice: Number(r[4]) || 0,
    memo: String(r[5] || ""),
    loggedAt: String(r[6] || ""),
  }));
}

function appendJournalRow(body) {
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  const sheet = ss.getSheetByName("TREND_Trade_Journal") || ss.insertSheet("TREND_Trade_Journal");
  const nowStr = Utilities.formatDate(new Date(), "Asia/Seoul", "yyyy-MM-dd HH:mm:ss");
  sheet.appendRow([
    body.date || nowStr.slice(0, 10),
    body.ticker || "",
    body.side || "BUY",
    Number(body.price) || 0,
    Number(body.stopPrice) || 0,
    body.memo || "",
    nowStr,
  ]);
}

function logExecution(status, message) {
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  const sheet = ss.getSheetByName("Execution_Logs");
  if (!sheet) return;
  const nowStr = Utilities.formatDate(new Date(), "Asia/Seoul", "yyyy-MM-dd HH:mm:ss");
  sheet.appendRow([nowStr, status, message]);
}

function jsonResponse(obj) {
  return ContentService.createTextOutput(JSON.stringify(obj)).setMimeType(ContentService.MimeType.JSON);
}
