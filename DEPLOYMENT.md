# usstock-tracker 部署與設定指南

本文件說明如何將 `usstock-tracker` 推送至 GitHub、啟用 GitHub Pages 與每日台灣時間 06:00 自動抓取排程，以及銜接既有台股專案的 Firebase 私密集合。

---

## 1. 建立 GitHub Repo 並推送程式碼

```bash
git init
git branch -M main
git add .
git commit -m "feat: initial usstock-tracker dual-track system"
git remote add origin https://github.com/<你的GitHub帳號>/usstock-tracker.git
git push -u origin main
```

---

## 2. 設定 GitHub Repository Secrets 與 Variables

前往 GitHub repo 的 **Settings → Secrets and variables → Actions**：

### Secrets（必要 / 機密設定）

| Secret 名稱 | 用途 | 取得方式 |
| --- | --- | --- |
| `FRED_API_KEY` | FRED 總經與 VIX 指標抓取 | 於 [FRED API](https://fred.stlouisfed.org/docs/api/api_key.html) 免費申請（未填時腳本會嘗試公開 CSV 備援） |
| `SEC_USER_AGENT` | SEC EDGAR Fair Access 規範識別字串 | 格式：`usstock-tracker your-email@domain.com`（SEC 規定須含聯絡信箱） |
| `VITE_FIREBASE_API_KEY` | 既有台股專案 Firebase Web Config | Firebase Console → 專案設定 → 您的應用程式 |
| `VITE_FIREBASE_AUTH_DOMAIN` | 既有台股專案 Firebase Auth Domain | 同上（記得於 Firebase Auth 加入 GitHub Pages 網域至 Authorized domains） |
| `VITE_FIREBASE_PROJECT_ID` | 既有台股專案 Firebase Project ID | 同上 |
| `VITE_FIREBASE_STORAGE_BUCKET` | 既有台股專案 Storage Bucket | 同上 |
| `VITE_FIREBASE_MESSAGING_SENDER_ID` | 既有台股專案 Messaging Sender ID | 同上 |
| `VITE_FIREBASE_APP_ID` | 既有台股專案 Firebase App ID | 同上 |
| `VITE_FIREBASE_DATABASE_ID` | （選填）若非 `(default)` 資料庫才需填入 | Firebase Console → Firestore |

### Variables（選填：覆寫每日掃描清單）

未設定或留空時，腳本會自動使用內建的擴大預設池（長線軌 214 檔、短線軌 200 檔），不需手動填入。僅在需要覆寫清單時才設定：

- `LONG_TRACK_TICKERS`：逗號分隔的美股代碼（覆寫長線軌預設 214 檔清單）
- `SHORT_TRACK_TICKERS`：逗號分隔的美股代碼（覆寫短線軌預設 200 檔清單）

---

## 3. 啟用 GitHub Pages

1. 前往 repo 的 **Settings → Pages**。
2. 在 **Build and deployment → Source** 選擇 **GitHub Actions**。
3. 前往 **Actions** 頁籤，確認 `Deploy usstock-tracker to GitHub Pages` 與 `Daily US Stock Data Pipeline (06:00 TST)` 皆已啟用。
4. 可於 **Actions → Daily US Stock Data Pipeline (06:00 TST) → Run workflow** 手動執行抓取，完成後會自動更新 `public/data/latest.json` 與 `public/data/options-history.json`（短線池免費 Yahoo 選擇權鏈盤後快照，無需額外 API Key；依美股交易日累積，滿 21 交易日顯示參考 IV Rank、滿 252 交易日為完整一年）並部署至：
   `https://<你的GitHub帳號>.github.io/usstock-tracker/`

---

## 4. 既有台股 Firebase 專案設定（私密集合）

1. **合併 Firestore Rules**：參考 repo 內的 `firestore.rules`，將 `usstock_private/{userId}/{document=**}` 規則段合併到既有台股專案的 Firestore Rules 並發布，確保僅登入本人可讀寫、完全不公開。
2. **新增授權網域**：前往 Firebase Console → Authentication → Settings → Authorized domains，新增 `<你的GitHub帳號>.github.io`。
3. **登入方式**：確認已啟用 Google 登入或 Email/Password 登入。

---

## 5. 本機測試抓取腳本

```bash
python3 -m venv .venv
source .venv/bin/activate
pip install -r scripts/requirements.txt
export FRED_API_KEY="你的FRED金鑰"
export SEC_USER_AGENT="usstock-tracker your-email@domain.com"
python scripts/fetch_usstock_data.py
```

產出的 `public/data/latest.json` 可直接在前端頁面或透過頂部「載入本地 JSON」按鈕檢視。
