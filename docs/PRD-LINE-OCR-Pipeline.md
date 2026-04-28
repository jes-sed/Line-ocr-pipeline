# PRD: LINE OCR Pipeline — รับบิล/สลิปผ่าน LINE

**Version:** 1.0  
**Date:** 2026-04-27  
**Owner:** Arm (COO)

---

## 1. Overview

ระบบอัตโนมัติรับรูปบิล/สลิปจาก LINE Group → OCR ด้วย Gemini → บันทึกข้อมูล + รูป

### Problem Statement
- หน้าสาขาส่งรูปบิล/สลิปใน LINE Group
- ต้องการบันทึกข้อมูลเป็นตัวเลขใน Sheets
- ต้องการเก็บรูปต้นฉบับไว้เป็นหลักฐาน

---

## 2. Workflow

### Current Flow (Manual)
```
หน้าสาขาแปะรูปใน LINE Group
    ↓
Arm ดูและพิมพ์ข้อมูลเอง
    ↓
บันทึกลง Sheets
```

### Proposed Flow (Automated)
```
หน้าสาขาแปะรูปใน LINE Group
    ↓
🪝 LINE Webhook → Google Apps Script
    ↓
📥 ดาวน์โหลดรูปจาก LINE API
    ↓
🔮 Gemini OCR (อ่านบิล)
    ↓
📊 บันทึกข้อมูล → Google Sheets
    ↓
💾 อัปโหลดรูป → Google Drive
    ↓
✅ ตอบกลับ LINE "บันทึกแล้ว" + ลิงก์รูป
```

---

## 3. Technical Architecture

### Stack
- **LINE Bot** — รับรูปจาก LINE Group
- **Google Apps Script** — Webhook endpoint + logic
- **Gemini API** — OCR อ่านบิล
- **Google Sheets** — ฐานข้อมูลรายจ่าย
- **Google Drive** — เก็บรูปต้นฉบับ

### Tools Required
| Tool | Status |
|---|---|
| LINE Bot (Messaging API) | ⏳ รอ Arm |
| Gemini API Key | ⏳ รอ Arm |
| Google Apps Script | ✅ เจสเขียนได้ |
| Google Sheets | ⏳ ต้องสร้าง |
| Google Drive | ⏳ ต้องสร้างโฟลเดอร์ |

---

## 4. Data Flow

### Step 1: Receive LINE Webhook
```
LINE Group ส่งรูป
    ↓
LINE Platform → POST webhook
    ↓
Apps Script doPost(e) รับ event
```

### Step 2: Download Image
```
LINE API: GET /v2/bot/message/{messageId}/content
    ↓
รูป binary (JPEG/PNG)
```

### Step 3: OCR with Gemini
```
Prompt: อ่านบิล/สลิปภาษาไทย → JSON
    ↓
Gemini อ่านแล้ว return:
{
  "date": "2026-04-27",
  "store": "ร้านปลาแซลมอน",
  "items": [{"name": "ปลาแซลมอน", "amount": 3500}],
  "total": 3500,
  "category": "วัตถุดิบ"
}
```

### Step 4: Save to Google Sheets
```
Sheet: รายจ่าย
Columns:
  A: วันที่
  B: ผู้ส่ง
  C: LINE User ID
  D: ประเภท
  E: Supplier
  F: รายการ
  G: จำนวนเงิน
  H: วันที่ครบกำหนด
  I: หมวด
  J: ลิงก์รูป
  K: สถานะ
```

### Step 5: Upload to Google Drive
```
Folder: /Holding Company/YYYY-MM/Bill-Images/สาขา-X/
Filename: YYYY-MM-DD_สาขา-X_xxxxx.jpg
```

### Step 6: Reply to LINE
```
✅ บันทึกแล้ว
📅 วันที่: 2026-04-27
🏪 ร้าน: ร้านปลาแซลมอน
💰 ยอด: ฿3,500
📂 หมวด: วัตถุดิบ
🖼️ ดูรูป: https://drive.google.com/...
```

---

## 5. Google Sheets Structure

### Header Row
| A | B | C | D | E | F | G | H | I | J | K |
|---|---|---|---|---|---|---|---|---|---|---|
| วันที่ | ผู้ส่ง | LINE User ID | ประเภท | Supplier | รายการ | จำนวนเงิน | วันที่ครบกำหนด | หมวด | ลิงก์รูป | สถานะ |

### Sample Data
| วันที่ | ผู้ส่ง | LINE User ID | ประเภท | Supplier | รายการ | จำนวนเงิน | วันที่ครบกำหนด | หมวด | ลิงก์รูป | สถานะ |
|---|---|---|---|---|---|---|---|---|---|---|
| 2026-04-27 | พี่จอย | Uxxx | บิล | ร้านปลาแซลมอน | ปลาแซลมอน | 3,500 | 2026-05-15 | วัตถุดิบ | https://drive.google.com/... | รอจ่าย |

---

## 6. Google Drive Structure

```
📁 Holding Company
└── 📁 Bill-Images
    └── 📁 2026-04
        ├── 📁 สาขา-1
        │   ├── 2026-04-27_สาขา1_abc123.jpg
        │   └── 2026-04-27_สาขา1_def456.jpg
        └── 📁 สาขา-2
            └── ...
```

---

## 7. LINE Reply Format

### Success
```
✅ บันทึกแล้ว
📅 วันที่: {date}
🏪 ร้าน: {store}
💰 ยอด: ฿{total}
📂 หมวด: {category}

🖼️ ดูรูป: {drive_link}
```

### Error (อ่านไม่ได้)
```
❌ ไม่สามารถอ่านยอดได้ กรุณาถ่ายรูปใหม่
```

---

## 8. Configuration Variables

```javascript
// LINE
const LINE_CHANNEL_ACCESS_TOKEN = 'YOUR_LINE_CHANNEL_ACCESS_TOKEN';

// Gemini
const GEMINI_API_KEY = 'YOUR_GEMINI_API_KEY';
const GEMINI_MODEL = 'gemini-2.0-flash';

// Google Sheets
const SPREADSHEET_ID = 'YOUR_SPREADSHEET_ID';
const SHEET_NAME = 'รายจ่าย'; // or 'เมษายน 2026'

// Google Drive
const DRIVE_FOLDER_ID = 'YOUR_DRIVE_FOLDER_ID';

// OCR Prompt
const OCR_PROMPT = `อ่านรูปบิล/สลิปภาษาไทย แล้ว return JSON:
{
  "date": "YYYY-MM-DD",
  "store": "ชื่อร้าน",
  "items": [{"name": "รายการ", "amount": ตัวเลข}],
  "total": ยอดรวม,
  "category": "วัตถุดิบ|ค่าเช่า|ค่าน้ำ|ค่าไฟ|เงินเดือน|อื่นๆ"
}
ถ้าอ่านไม่ได้ให้ return null`;
```

---

## 9. Deployment Steps

### Step 1: สร้าง Google Apps Script
1. ไปที่ [script.google.com](https://script.google.com)
2. สร้าง Project ใหม่
3. Copy-paste โค้ดจากเจส
4. Deploy → New deployment → Web App
5. Execute as: Me, Who has access: Anyone

### Step 2: ตั้งค่า LINE Webhook
1. LINE Developers Console → Messaging API
2. Webhook URL: ใส่ URL จาก Step 1
3. Enable Webhook
4. Disable Auto-reply

### Step 3: สร้าง Google Sheets
1. สร้าง Sheet ใหม่
2. ตั้ง Header ตาม Section 5
3. Copy Spreadsheet ID จาก URL

### Step 4: สร้าง Google Drive Folder
1. สร้างโฟลเดอร์ตาม Section 6
2. Copy Folder ID จาก URL

### Step 5: Update Configuration
1. ใส่ LINE Channel Access Token
2. ใส่ Gemini API Key
3. ใส่ Spreadsheet ID
4. ใส่ Drive Folder ID

---

## 10. Future Enhancements (v2)

- [ ] Filter ตาม LINE User ID (คนโอนหลัก = ฝากเงิน)
- [ ] แยก Sheet ตามสาขา (Router)
- [ ] สรุปยอดจ่ายวันที่ 15, 30
- [ ] ดึงข้อมูล Freshket, Polar Bear อัตโนมัติ
- [ ] LINE Notify แจ้งเตือนวันจ่าย

---

## 11. Acceptance Criteria

| # | Criteria | Test |
|---|---|---|
| 1 | รูปจาก LINE Group → ถูกบันทึกลง Sheets | ส่งรูปใน LINE → ดูใน Sheet |
| 2 | รูปถูกอัปโหลดลง Drive | ดูใน Drive folder |
| 3 | LINE reply มีข้อมูลถูกต้อง | ดูใน LINE |
| 4 | Error handling — ถ้าอ่านไม่ได้ | ส่งรูปเบลอ → reply error |

---

## 12. Estimated Cost

| Item | Cost |
|---|---|
| LINE Bot | ฟรี |
| Google Apps Script | ฟรี |
| Gemini OCR (1,000 calls) | ~฿5-10 |
| Google Drive (5GB) | ฟรี |

---

## 13. Status

| Item | Status |
|---|---|
| PRD | ✅ ร่างนี้ |
| Apps Script Code | ⏳ รอ approve |
| LINE Credentials | ⏳ รอ Arm |
| Gemini API Key | ⏳ รอ Arm |
| Google Sheets Setup | ⏳ รอ Arm |
| Google Drive Setup | ⏳ รอ Arm |