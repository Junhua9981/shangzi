<p align="center">
  <img src="store/icon.svg" width="96" height="96" alt="上字的圖示">
</p>

<h1 align="center">上字</h1>

<p align="center">
  <a href="https://github.com/Junhua9981/shangzi/actions/workflows/test.yml"><img src="https://img.shields.io/github/actions/workflow/status/Junhua9981/shangzi/test.yml?branch=main&amp;label=CI&amp;logo=github" alt="CI"></a>
  <a href="LICENSE"><img src="https://img.shields.io/badge/License-Apache_2.0-0a7bbb" alt="License: Apache 2.0"></a>
  <a href="https://github.com/Junhua9981/shangzi/stargazers"><img src="https://img.shields.io/github/stars/Junhua9981/shangzi?label=stars&amp;logo=github&amp;style=flat&amp;color=0a7bbb" alt="GitHub stars"></a>
  <a href="extension"><img src="https://img.shields.io/badge/Chrome-123%2B-4285F4?logo=googlechrome&amp;logoColor=white" alt="Chrome 123+"></a>
  <a href="pipeline"><img src="https://img.shields.io/badge/Python-3.11%2B-3776AB?logo=python&amp;logoColor=white" alt="Python 3.11+"></a>
</p>

<p align="center">
  <b>在 YouTube 載入自己的字幕，每位講者有自己的顏色和名字。</b>
</p>

![影片旁邊有逐字稿，字幕標出說話的人](store/images/screenshot-1-speakers.png)

這個倉庫有兩樣東西，可以分開用：

| | 做什麼 | 給誰用 |
|---|---|---|
| [**外掛**](extension) | Chrome 擴充功能。把字幕檔拖到 YouTube 影片上就能看、能改、能匯出 | 手上有字幕檔的人 |
| [**字幕流程**](pipeline) | 影片變字幕：語音辨識、校對、認出誰在說話 | 想幫影片上字幕的人 |

起因是想幫一個很多人搶著講話的節目上字幕。一般的字幕只有字，看不出是誰說的；能載入自己字幕的外掛又都不好看，所以兩邊都自己做。

## 外掛

- **拖進去就能看**：SRT、VTT、ASS、SBV、SUB、SMI、LRC、TTML、YTT，還有 YouTube 和 Whisper 的 JSON 都能讀。Big5 編碼的舊檔也行。
- **看得出誰在說話**：每個人有自己的顏色和名字，兩個人同時說話會分兩行。「聲軌圖」一眼看出誰在什麼時候開口。
- **子母視窗**：只有影片和字幕的小視窗，永遠浮在最上層，切到別的程式也看得到。
- **逐字稿**：跟著影片走，可以搜尋、點句跳轉、直接改字、改時間、換講者，改錯能復原。
- **四種樣式**：綜藝、字卡、簡潔、電影，大小、位置、字體都能調。
- **匯出**：SRT、寫了名字的 SRT、保留講者的 VTT，和可以上傳到 YouTube 的彩色 CC（YTT）。

![子母視窗浮在別的程式上面](store/images/screenshot-5-floating.png)

### 安裝

沒有放上 Chrome 商店，用開發人員模式裝：

1. 下載這個倉庫（Code → Download ZIP）並解壓縮。
2. 打開 `chrome://extensions`，開啟右上角的「開發人員模式」。
3. 按「載入未封裝項目」，選 `extension` 資料夾。
4. 重新整理 YouTube 影片頁，把字幕檔拖到影片上。想先試試看，可以用 [`tests/fixtures/hotpot.vtt`](tests/fixtures/hotpot.vtt)。

需要 Chrome 123 以上的電腦版。

### 快捷鍵

在逐字稿點一句之後：

| 按鍵 | 作用 |
|---|---|
| `1`–`9` | 換成第幾位講者，順序跟聲軌圖一樣 |
| `0` | 拿掉名字 |
| `↑` `↓` | 上一句、下一句 |
| `Enter` | 改字 |
| `Ctrl` + `Z` | 復原 |

在子母視窗裡：空白鍵播放或暫停，`←` `→` 跳 5 秒，`C` 開關字幕，`M` 靜音。

### 隱私

字幕、設定和修改都只存在你的瀏覽器裡。沒有伺服器、沒有追蹤、不會上傳任何東西。詳見[隱私權政策](PRIVACY.md)。

## 字幕流程

```mermaid
flowchart LR
  A[影音檔] --> B[聽寫三次<br>MOSS ×2、Breeze]
  B --> C[校對<br>只看不一樣的地方]
  C --> D[字幕 SRT]
  B --> E[聲紋分堆]
  E --> F[你聽幾句<br>寫下是誰]
  F --> G[其他句子自動標名字]
  C --> G
  G --> H[有名字和顏色的字幕]
```

```bash
pip install -e "pipeline[asr]"
subs init myshow        # 開專案，填人名和專有名詞
subs listen myshow      # 聽寫，要 NVIDIA 顯示卡
subs build myshow       # 套用校對，輸出 SRT
subs voices myshow      # 把聲音分堆，讓你聽是誰
subs name myshow        # 標名字，輸出 SRT、VTT、YTT
```

程式分得出「這兩句是同一個人」，但**不會知道那個人叫什麼**。名字要由認得聲音的人指定幾句當樣本，剩下的它再去認，沒把握的留白不亂標。

完整說明、實測準確度和限制在 [pipeline/README.md](pipeline/README.md)。

## 開發

```
extension/   外掛本體，沒有建置步驟，改了直接重新載入
pipeline/    字幕流程，Python 套件
tests/       外掛的測試；browser/ 會開真的 Chromium，連到假的影片頁
store/       上架用的圖片和文案
scripts/     打包、重拍截圖
```

```bash
npm install && npx playwright install chromium
npm test                  # 字幕檔讀寫
npm run test:browser      # 在瀏覽器裡操作外掛
npm run zip               # 打包成 dist/shangzi-版本.zip
npm run screenshots       # 重拍商店截圖
npm run icons             # 從 store/icon.svg 重做圖示和分享圖

pip install -e "pipeline[dev]" && pytest pipeline    # 不用顯示卡
```

外掛的程式從哪裡看起：

- `js/parse.js` 讀寫字幕檔，純函式。要加新格式改這裡。
- `js/main.js` 接到 YouTube 頁面：找影片、換頁、存檔、復原。
- `js/overlay.js` 影片上的字幕，`js/pip.js` 子母視窗，`js/panel.js` 旁邊的面板，`js/styles.js` 所有樣式。
- `js/bridge.js` 唯一在 YouTube 自己環境裡執行的程式，只負責請播放器跳到某個時間。

想自己上架的話，步驟和文案在 [store/README.md](store/README.md)。

## 用到的東西

- 字體：[Huninn（粉圓）](https://github.com/justfont/Huninn)，justfont，SIL OFL 1.1，授權全文在 `extension/fonts/OFL.txt`
- 語音辨識：[MOSS-Transcribe-Diarize](https://github.com/OpenMOSS/MOSS-Transcribe-Diarize)、[Breeze-ASR-25](https://huggingface.co/MediaTek-Research/Breeze-ASR-25)
- 聲紋：[3D-Speaker](https://github.com/modelscope/3D-Speaker) 的模型，用 [sherpa-onnx](https://github.com/k2-fsa/sherpa-onnx) 執行
- YTT 格式：[YTSubConverter](https://github.com/arcusmaximus/YTSubConverter) 整理的說明

截圖裡的畫面是自己畫的，對話是虛構的。本專案與 YouTube、Google 無關。

## 授權

程式碼用 [Apache License 2.0](LICENSE)。可以自由使用、修改和散布，也可以商用，條件是：

- 附上 [`LICENSE`](LICENSE) 和 [`NOTICE`](NOTICE)，保留裡面的署名和程式檔開頭的版權宣告。
- 改過的檔案要註明有改過。

用在產品裡的話，請在「關於」或說明頁寫上「使用 [上字 shangzi](https://github.com/Junhua9981/shangzi)，作者 Junhua9981」。這一句是希望，不是授權條件。

內附的粉圓字體是 SIL OFL 1.1。語音辨識和聲紋模型不在這個倉庫裡，各有自己的授權。

---

**In English:** *Shangzi* is a Chrome extension that loads your own subtitle files on YouTube, with a colour and name for each speaker, a searchable editable transcript, and an always-on-top window that shows only the video and subtitles. The repository also contains a Python pipeline that turns multi-speaker videos into speaker-labelled subtitles (ASR, review sheet, voice matching). The interface is in Traditional Chinese. It is not on the Chrome Web Store: download the repository and load the `extension` folder as an unpacked extension. Licensed under Apache 2.0; keep the `NOTICE` file when you redistribute it.
