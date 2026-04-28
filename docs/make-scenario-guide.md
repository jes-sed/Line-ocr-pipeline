# Make.com Scenario Guide — LINE OCR Pipeline
## รับรูปบิล/สลิปจาก LINE → OCR → บันทึก Google Sheets

---

## 📋 Scenario: OCR บิล/สลิป 8 สาขา

### Step 1: สร้าง Scenario ใหม่

1. เปิด [make.com](https://make.com)
2. คลิก **Create a new scenario**
3. คลิก **+** ตรงกลาง → เพิ่ม Module

---

### Step 2: Module 1 — LINE Webhook

```
App: Webhooks
Module: Custom Webhook

→ คลิก "Add" → สร้าง webhook ใหม่
→ Copy webhook URL
→ ไปวางใน LINE Developers Console (Webhook URL)
```

**หมายเหตุ:** ต้องไปตั้ง Webhook URL ใน LINE Developers Console ก่อน:
- LINE Developers Console → Your Bot → Messaging API
- วาง URL ที่ copy มาในช่อง Webhook URL
- Enable Use Webhook

---

### Step 3: Module 2 — Download Image (LINE)

```
App: HTTP
Module: Make a request

URL: https://api-data.line.me/v2/bot/message/{{1.events[0].message.id}}/content

Method: GET

Headers:
  Authorization: Bearer YOUR_LINE_CHANNEL_ACCESS_TOKEN
```

**หมายเหตุ:** แทนที่ `YOUR_LINE_CHANNEL_ACCESS_TOKEN` ด้วยค่าจริง

---

### Step 4: Module 3 — Gemini OCR

```
App: HTTP
Module: Make a request

URL: https://generativelanguage.googleapis.com/v1beta/models/gemini-2.0-flash:generateContent?key=YOUR_GEMINI_API_KEY

Method: POST

Headers:
  Content-Type: application/json

Body type: Raw
Content Type: application/json

Body:
{
  "contents": {
    "parts": [
      {
        "inlineData": {
          "mimeType": "image/jpeg",
          "data": "{{toBase64(2.data)}}"
        }
      },
      {
        "text": "อ่านรูปบิล/สลิปภาษาไทยนี้ แล้วแยกข้อมูลออกมาในรูปแบบ JSON ที่ถูกต้อง:\n\nRequired JSON format:\n{\n  \"date\": \"YYYY-MM-DD\", หรือ วันที่จริงที่อ่านได้\n  \"store\": \"ชื่อร้านค้า\",\n  \"items\": [\n    {\"name\": \"รายการที่ 1\", \"amount\": ตัวเลข},\n    {\"name\": \"รายการที่ 2\", \"amount\": ตัวเลข}\n  ],\n  \"total\": ตัวเลขยอดรวม,\n  \"category\": \"วัตถุดิบ\" หรือ \"ค่าเช่า\" หรือ \"ค่าน้ำ\" หรือ \"ค่าไฟ\" หรือ \"เงินเดือน\" หรือ \"อื่นๆ\"\n}\n\nกรุณาอ่านวันที่จากบิล/สลิปแล้วแปลงเป็น YYYY-MM-DD\nถ้าอ่านไม่ได้ให้ใช้ date วันที่ปัจจุบัน\nถ้าไม่มีข้อมูลให้ใส่ null"
      }
    ]
  },
  "generationConfig": {
    "responseMimeType": "application/json",
    "temperature": 0.1
  }
}

Parse response: Yes
```

**หมายเหตุ:** 
- แทนที่ `YOUR_GEMINI_API_KEY` ด้วยค่าจริงจาก Google AI Studio
- ใช้ `toBase64()` function ของ Make.com

---

### Step 5: Module 4 — Parse JSON

```
App: JSON
Module: Parse JSON

JSON string: {{3.data}}
```

**หมายเหตุ:** ใช้ `{{3.data}}` หรือ `{{3.candidates[].content.parts[].text}}` ขึ้นอยู่กับ response structure จริง

---

### Step 6: Module 5 — Router (แยกสาขา)

```
App: Tools หรือ Built-in
Module: Router

เพิ่ม 2 branches:

Branch 1: ถ้า amount > 0 → บันทึกสำเร็จ
Branch 2: ถ้า amount = null/0 → แจ้ง error
```

**Filter Branch 1:**
```
{{4.amount}} > 0
```

**Filter Branch 2:**
```
{{4.amount}} <= 0 หรือ {{4.amount}} is empty
```

---

### Step 7: Module 6 — Google Sheets (เพิ่มใน Branch 1)

```
App: Google Sheets
Module: Add a row

Connection: (สร้าง connection ใหม่ → Sign in with Google → jessica@richtastehub.com)

Spreadsheet: YOUR_SPREADSHEET_ID
Sheet name: เมษายน 2026

Values:
  Column A (วันที่):     {{4.date}}
  Column B (หมวด):       {{4.category}}
  Column C (รายการ):     {{4.items}}
  Column D (จำนวนเงิน): {{4.total}}
  Column E (ร้านค้า):     {{4.store}}
  Column F (ผู้ส่ง):     {{1.source.userId}}
  Column G (ลิงก์รูป):   {{2.data}}
```

**หมายเหตุ:** 
- หา Spreadsheet ID จาก URL: `https://docs.google.com/spreadsheets/d/SPREADSHEET_ID/edit`
- สร้าง Google Sheets สำหรับแต่ละสาขาก่อน (ใช้ fin-spreadsheet skill)

---

### Step 8: Module 7 — Reply LINE (บันทึกสำเร็จ)

```
App: LINE
Module: Send Reply Message

Connection: LINE Bot (สร้าง connection ใหม่)

User ID: {{1.source.userId}}
Reply Token: {{1.replyToken}}

Message type: Text
Message content:
✅ บันทึกแล้ว
📅 {{4.date}}
🏪 {{4.store}}
💰 ยอด: ฿{{4.total}}
📂 หมวด: {{4.category}}
```

---

### Step 9: Module 8 — Reply LINE (Error) ใน Branch 2

```
App: LINE
Module: Send Reply Message

Connection: LINE Bot

User ID: {{1.source.userId}}
Reply Token: {{1.replyToken}}

Message type: Text
Message content:
❌ ไม่สามารถอ่านยอดได้ค่ะ กรุณาถ่ายรูปใหม่
```

---

## 📊 Complete Flow

```
LINE ส่งรูปบิล
    ↓
🪝 Webhook trigger
    ↓
📥 Download image (LINE API)
    ↓
🔮 Gemini OCR (อ่านบิล)
    ↓
📦 Parse JSON
    ↓
🔀 Router (ตรวจสอบ amount)
    ├─ Amount > 0 → ✅ Google Sheets Add Row → LINE Reply สำเร็จ
    └─ Amount = 0 → ❌ LINE Reply error
```

---

## 🔑 Variables ที่ต้องแทนที่

| Variable | หาได้ที่ไหน |
|---|---|
| LINE_CHANNEL_ACCESS_TOKEN | LINE Developers Console → Messaging API → Channel Access Token |
| GEMINI_API_KEY | Google AI Studio → API Key |
| SPREADSHEET_ID | Google Sheets URL → `/spreadsheets/d/ID/edit` |
| LINE_USER_ID | LINE Developers Console → หรือดึงจาก webhook event |

---

## ⚠️ สิ่งที่ต้องมีก่อนเริ่ม

1. ✅ LINE Bot ที่มี Webhook enabled
2. ✅ LINE Channel Access Token
3. ✅ Make.com account ($9/เดือน)
4. ✅ Gemini API Key
5. ✅ Google Sheets รายจ่าย 8 สาขา (สร้างด้วย fin-spreadsheet skill)

---

## 🔄 ถ้าต้องการแยกสาขา (Router ขั้นสูง)

ถ้ามี 8 สาขา → ใช้ **Router หลายชั้น**:

```
Module 5a: Router — Group ID
  ├── Group = "Kinroll_Branch1" → Sheet 1
  ├── Group = "Kinroll_Branch2" → Sheet 2
  ├── Group = "OnrollNori_Branch1" → Sheet 7
  └── Group = "OnrollNori_Branch2" → Sheet 8
```

ใช้ filter: `{{1.source.groupId}} = "YOUR_GROUP_ID"`