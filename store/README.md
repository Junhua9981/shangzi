# 上架到 Chrome 線上應用程式商店

目前沒有上架。以下是整理好的步驟，之後想上架時用。

## 第一次上架

第一版只能在網頁後台手動上傳，之後的更新才能用 API。

### 1. 開發者帳號

- 到 <https://chrome.google.com/webstore/devconsole>，用要發布的 Google 帳號登入，同意條款並付一次性註冊費。
- 這個 Google 帳號要開兩步驟驗證，否則不能發布。
- 開發者 email **建立後不能改**，審查通知也寄到這裡，先想好要用哪個。
- 新帳號最多同時上架兩個擴充功能，要更多得申請。

### 2. 隱私權政策要有公開網址

資料只存在本機的外掛也要附。倉庫公開之後，直接用 `PRIVACY.md` 在 GitHub 上的網址就可以。

### 3. 打包上傳

```bash
npm run zip     # → dist/shangzi-版本.zip
```

後台按「新增項目」上傳。

### 4. 「商店資訊」分頁

**說明**

> 把字幕檔拖到 YouTube 影片上，就能看。
>
> 上字讓你在 YouTube 載入自己的字幕，而且好看。SRT、VTT、ASS、SBV、SUB、SMI、LRC、TTML、YTT 和 Whisper 的 JSON 都能讀，檔案裡的顏色也會保留。
>
> ・每位講者有自己的顏色和名字，很多人搶話也看得懂
> ・子母視窗：只有影片和字幕，永遠浮在最上層，做別的事也能看
> ・四種字幕樣式：綜藝、字卡、簡潔、電影，大小、位置、字體都能調
> ・聲軌圖一眼看出誰在什麼時候說話，點一下就跳過去
> ・逐字稿跟著影片走，可以搜尋、點句跳轉
> ・直接改字、改時間、換講者，改錯了能復原
> ・匯出 SRT、保留講者的 VTT，或可以上傳到 YouTube 的彩色 CC（YTT）
> ・同一支影片下次打開，字幕還在
>
> 字幕只存在你的瀏覽器裡，不會上傳。不用註冊，沒有廣告。
>
> 本擴充功能與 YouTube、Google 無關。

**類別**：娛樂（或「工具」）　**語言**：中文（繁體）

**圖片**，都在 `images/`：

| 欄位 | 檔案 |
|---|---|
| 螢幕截圖（1280×800，五張） | `screenshot-1` 到 `screenshot-5` |
| 小型宣傳圖（440×280） | `promo-small-440x280.png` |
| 大型宣傳圖（1400×560，選填） | `promo-marquee-1400x560.png` |

圖示已經在 zip 裡。介面改了要重拍截圖：`npm run screenshots`。

### 5. 「隱私權」分頁

**單一用途**

> 在 YouTube 影片上載入、顯示和編輯使用者自己的字幕檔。

**storage 的理由**

> 把使用者載入的字幕、修改內容和樣式設定存在本機，下次打開同一支影片時自動顯示。

**unlimitedStorage 的理由**

> 長影片的字幕加上修改內容可能很大，使用者也可能存很多支影片的字幕，會超過預設的 10 MB。資料只存在本機。

**主機權限（www.youtube.com）的理由**

> 需要在 YouTube 影片頁上顯示字幕和面板，並讀取播放時間讓字幕對上影片；打開子母視窗時，把影片和字幕移到小視窗播放。不會在其他網站執行。

**遠端程式碼**（如果有這一欄）：否，所有程式都在 zip 裡。

**資料使用**：這個外掛不會傳出任何資料，但它會在本機存影片代號、標題和字幕。Google 對只在本機處理的資料也要求揭露，建議勾「網站內容」，再勾下面的聲明。

**隱私權政策網址**：第 2 步的網址。

### 6. 送審

- 「發布」分頁選公開範圍。想先給朋友試，選「不公開」，只有拿到連結的人看得到。
- 按「提交審查」。取消勾選自動發布的話，審過之後有 30 天可以自己挑時間上線，過期會變回草稿。
- 多數幾天內審完，也可能要幾週。新帳號和新外掛通常比較久；超過三週沒消息可以聯絡客服。
- 被退件會收到 email，寫明違反哪一條。

## 之後更新

1. 改 `extension/manifest.json` 和 `package.json` 的版本號，兩個要一樣。
2. `npm test && npm run test:browser && npm run zip`
3. 後台打開這個項目，「套件」分頁上傳新的 zip，再送審。

想自動化的話，商店有 API 可以上傳和送審既有的項目。

## 資料來源

2026 年 12 月查的官方文件：[註冊](https://developer.chrome.com/docs/webstore/register)、[發布](https://developer.chrome.com/docs/webstore/publish)、[隱私權分頁](https://developer.chrome.com/docs/webstore/cws-dashboard-privacy)、[使用者資料常見問題](https://developer.chrome.com/docs/webstore/program-policies/user-data-faq)、[圖片規格](https://developer.chrome.com/docs/webstore/images)、[審查](https://developer.chrome.com/docs/webstore/review-process)、[API](https://developer.chrome.com/docs/webstore/using-api)
