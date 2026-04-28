# LINE OCR Pipeline

ระบบรับบิล/สลิปผ่าน LINE → OCR ด้วย Gemini → บันทึกข้อมูล + รูปไป Google Sheets และ Drive

## Overview

```
LINE Group → LINE Bot Webhook → Google Apps Script → Gemini OCR → Google Sheets + Drive
```

## Setup

### 1. Google Apps Script
- ดู `src/line-ocr-apps-script.gs`
- Deploy → Web App → Anyone can access

### 2. LINE Bot
- สร้าง Messaging API channel
- ใส่ Webhook URL จาก Apps Script

### 3. Configuration
- LINE Channel Access Token
- Gemini API Key
- Google Sheets ID
- Google Drive Folder ID

## Files

```
.
├── README.md
├── src/
│   └── line-ocr-apps-script.gs   # Main Apps Script
├── docs/
│   ├── setup-guide.md            # Step-by-step setup
│   └── google-sheets-structure.md # Sheets format
└── scripts/
    └── test-local.js             # Local test script
```

## License
MIT