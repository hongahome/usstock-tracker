export function DeploymentGuideView() {
  const repoFiles = [
    { path: '.github/workflows/daily-data.yml', role: '每日台灣時間 06:00（UTC 22:00）執行 Python 抓取並更新 latest.json 與 options-history.json，完成後觸發 Pages 部署' },
    { path: '.github/workflows/deploy-pages.yml', role: '建置靜態前端（base: /usstock-tracker/，checkout ref: main）並發布至 GitHub Pages' },
    { path: 'scripts/fetch_usstock_data.py', role: '串接 FRED、yfinance（批次下載）、SEC EDGAR（節流）與免費 Yahoo 選擇權鏈，預設掃描長線 200 檔與短線 200 檔，產出 public/data/latest.json' },
    { path: 'scripts/options_pipeline.py', role: '免費 Yahoo 選擇權鏈（yfinance option_chain）盤後抓取、Call/Put Wall、概略 ATM IV、歷史快照 upsert 與 IV Rank（21日參考 / 252日一年）計算模組（無需付費金鑰）' },
    { path: 'src/data/defaultTickers.ts', role: '與抓取腳本同步之預設股票池定義（長線軌 200 檔、短線軌 200 檔）' },
    { path: 'scripts/requirements.txt', role: 'Python 執行環境套件清單（yfinance, requests, pandas, numpy）' },
    { path: 'public/data/latest.json', role: '前端讀取的每日最新靜態 JSON 數據檔（不編造假資料）' },
    { path: 'public/data/options-history.json', role: '短線軌選擇權每日盤後快照歷史檔（依美股交易日 upsert 累積，供 IV Rank 計算；損壞時不自動覆寫）' },
    { path: 'firestore.rules', role: 'usstock_private/{userId}/notes 私密集合安全規則（合併至既有台股 Firebase 專案）' },
    { path: '.env.example', role: '列出所有必要環境變數名稱範本，不含任何真實金鑰' },
    { path: 'DEPLOYMENT.md', role: '完整手動建置 GitHub repo、啟用 Pages 與 Actions 的操作手冊' },
  ];

  const requiredSecrets = [
    { name: 'FRED_API_KEY', scope: 'GitHub Actions (資料抓取)', note: 'FRED 免費 API Key（未填時嘗試公開 CSV 備援）' },
    { name: 'SEC_USER_AGENT', scope: 'GitHub Actions (資料抓取)', note: '格式：usstock-tracker your-email@domain.com（SEC Fair Access 必填）' },
    { name: 'VITE_FIREBASE_API_KEY', scope: '前端建置 (沿用台股專案)', note: '既有 Firebase Web App API Key' },
    { name: 'VITE_FIREBASE_AUTH_DOMAIN', scope: '前端建置 (沿用台股專案)', note: '既有 Firebase Auth Domain（須將 github.io 加入授權網域）' },
    { name: 'VITE_FIREBASE_PROJECT_ID', scope: '前端建置 (沿用台股專案)', note: '既有 Firebase Project ID' },
    { name: 'VITE_FIREBASE_STORAGE_BUCKET', scope: '前端建置 (沿用台股專案)', note: '既有 Firebase Storage Bucket' },
    { name: 'VITE_FIREBASE_MESSAGING_SENDER_ID', scope: '前端建置 (沿用台股專案)', note: '既有 Firebase Messaging Sender ID' },
    { name: 'VITE_FIREBASE_APP_ID', scope: '前端建置 (沿用台股專案)', note: '既有 Firebase Web App ID' },
    { name: 'VITE_FIREBASE_DATABASE_ID', scope: '選填 (沿用台股專案)', note: '僅當既有專案使用非 (default) Firestore 資料庫時填入' },
  ];

  return (
    <div className="space-y-8">
      <section className="border border-slate-200 bg-white p-6 space-y-2">
        <div className="text-xs font-semibold text-slate-600">
          GitHub Repo：usstock-tracker · GitHub Pages · GitHub Actions（06:00 TST）
        </div>
        <h1 className="text-xl font-semibold text-slate-900">上架架構與手動啟用清單</h1>
        <p className="text-sm text-slate-700">
          本環境無法直接存取你的 GitHub 帳號建立 repo 或執行推送部署；完整檔案、workflow 與抓取腳本均已產出，請依下列步驟完成上架。
        </p>
      </section>

      {/* Manual Steps */}
      <section className="border border-slate-200 bg-white p-6 space-y-4">
        <h2 className="text-base font-semibold text-slate-900">Lin 需手動完成的啟用步驟</h2>
        <ol className="list-decimal pl-5 space-y-2.5 text-sm text-slate-700">
          <li>
            於 GitHub 建立名為 <span className="font-mono-tabular font-semibold text-slate-900">usstock-tracker</span> 的 repository，並將本專案全部檔案推送至 <span className="font-mono-tabular">main</span> 分支。
          </li>
          <li>
            前往 <span className="font-medium text-slate-900">Settings → Secrets and variables → Actions</span>，逐一填入下方所列的 Repository Secrets（<span className="font-mono-tabular">LONG_TRACK_TICKERS</span> 與 <span className="font-mono-tabular">SHORT_TRACK_TICKERS</span> 留空時會自動使用內建的長線 200 檔與短線 200 檔預設池）。
          </li>
          <li>
            前往 <span className="font-medium text-slate-900">Settings → Pages</span>，將 Build and deployment Source 切換為 <span className="font-medium text-slate-900">GitHub Actions</span>。
          </li>
          <li>
            前往 <span className="font-medium text-slate-900">Actions</span> 頁籤，確認排程 workflow 已啟用，並手動點選 <span className="font-medium text-slate-900">Daily US Stock Data Pipeline (06:00 TST) → Run workflow</span> 產出第一份 <span className="font-mono-tabular">public/data/latest.json</span>，完成後將自動觸發 Pages 部署。
          </li>
          <li>
            於既有台股 Firebase 專案中，合併 <span className="font-mono-tabular">firestore.rules</span> 的 <span className="font-mono-tabular">usstock_private</span> 規則段，並於 Firebase Authentication 的 Authorized domains 新增 <span className="font-mono-tabular">{'<帳號>.github.io'}</span>。
          </li>
        </ol>
      </section>

      {/* Repo Files Table */}
      <section className="space-y-3">
        <div className="border-b border-slate-200 pb-2">
          <h2 className="text-base font-semibold text-slate-900">已產出之核心 Repo 檔案結構</h2>
        </div>
        <div className="overflow-x-auto border border-slate-200 bg-white">
          <table className="w-full text-left text-sm">
            <thead className="border-b border-slate-200 bg-slate-50 text-xs font-medium text-slate-600">
              <tr>
                <th className="px-4 py-3">檔案路徑</th>
                <th className="px-4 py-3">用途說明</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-200">
              {repoFiles.map((f) => (
                <tr key={f.path} className="hover:bg-slate-50/70">
                  <td className="px-4 py-3 font-mono-tabular text-xs font-medium text-slate-900 whitespace-nowrap">
                    {f.path}
                  </td>
                  <td className="px-4 py-3 text-xs text-slate-700">{f.role}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>

      {/* Required Secrets Table */}
      <section className="space-y-3">
        <div className="border-b border-slate-200 pb-2">
          <h2 className="text-base font-semibold text-slate-900">需要 Lin 自行填入的設定項目名稱（絕不寫死於程式碼）</h2>
        </div>
        <div className="overflow-x-auto border border-slate-200 bg-white">
          <table className="w-full text-left text-sm">
            <thead className="border-b border-slate-200 bg-slate-50 text-xs font-medium text-slate-600">
              <tr>
                <th className="px-4 py-3">變數 / Secret 名稱</th>
                <th className="px-4 py-3">使用範圍</th>
                <th className="px-4 py-3">說明</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-200">
              {requiredSecrets.map((s) => (
                <tr key={s.name} className="hover:bg-slate-50/70">
                  <td className="px-4 py-3 font-mono-tabular text-xs font-semibold text-slate-900 whitespace-nowrap">
                    {s.name}
                  </td>
                  <td className="px-4 py-3 text-xs text-slate-700 whitespace-nowrap">{s.scope}</td>
                  <td className="px-4 py-3 text-xs text-slate-600">{s.note}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>
    </div>
  );
}
