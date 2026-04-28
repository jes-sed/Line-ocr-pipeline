/**
 * LINE OCR Pipeline v1.2
 * รับบิล/สลิปจาก LINE → OCR ด้วย Gemini → บันทึก Google Sheets + Drive
 * 
 * v1.2 Fixes (จาก Code Review):
 * - ลบ hardcoded secrets ออกจาก setupConfig
 * - เพิ่ม LINE_CHANNEL_SECRET ใน setup
 * - สลับลำดับ: OCR ก่อน upload
 * - เพิ่ม check saveToSheets ก่อน reply success
 * - ใช้ CacheService สำหรับ duplicate guard (persistent)
 * - เพิ่ม rate limiting
 * - เพิ่ม input validation
 * - เก็บ LINE Group/Source
 * - เพิ่ม retry logic
 * - ตัด prompt ให้สั้นลง
 * - เพิ่ม random string ใน filename
 */

// ============================================
// CONFIG - ใช้ PropertiesService
// ============================================
function getConfig() {
  const props = PropertiesService.getScriptProperties();
  return {
    LINE_ACCESS_TOKEN: props.getProperty('LINE_ACCESS_TOKEN'),
    LINE_CHANNEL_SECRET: props.getProperty('LINE_CHANNEL_SECRET'),
    GEMINI_API_KEY: props.getProperty('GEMINI_API_KEY'),
    GEMINI_MODEL: 'gemini-2.0-flash',
    SPREADSHEET_ID: props.getProperty('SPREADSHEET_ID') || '1IG4Xf4cIFGAWnqvUmgY619EyA0S3fa-ApTDMG4_neNU',
    SHEET_NAME: props.getProperty('SHEET_NAME') || 'Sheet1',
    DRIVE_FOLDER_ID: props.getProperty('DRIVE_FOLDER_ID') || '1cYmg42zkU5ij5Lmx86iBwkzpSUOxX7JD',
    MAIN_TRANSFER_USER_ID: props.getProperty('MAIN_TRANSFER_USER_ID') || '',
  };
}

// ============================================
// SETUP - รันครั้งเดียวเพื่อตั้งค่า secrets
// แก้ค่าตรงนี้ก่อนรัน
// ============================================
function setupConfig() {
  const props = PropertiesService.getScriptProperties();
  
  // ==== ใส่ค่าจริงตรงนี้ ====
  // LINE Channel Access Token (จาก LINE Developers Console)
  props.setProperty('LINE_ACCESS_TOKEN', 'YOUR_LINE_ACCESS_TOKEN');
  
  // LINE Channel Secret (จาก LINE Developers Console)
  props.setProperty('LINE_CHANNEL_SECRET', 'YOUR_LINE_CHANNEL_SECRET');
  
  // Gemini API Key (จาก Google AI Studio)
  props.setProperty('GEMINI_API_KEY', 'YOUR_GEMINI_API_KEY');
  
  // Spreadsheet ID
  props.setProperty('SPREADSHEET_ID', '1IG4Xf4cIFGAWnqvUmgY619EyA0S3fa-ApTDMG4_neNU');
  props.setProperty('SHEET_NAME', 'Sheet1');
  
  // Google Drive Folder ID
  props.setProperty('DRIVE_FOLDER_ID', '1cYmg42zkU5ij5Lmx86iBwkzpSUOxX7JD');
  
  // LINE User ID ของคนโอนหลัก (ถ้ามี)
  props.setProperty('MAIN_TRANSFER_USER_ID', '');
  
  console.log('✅ CONFIG SETUP COMPLETE - อย่าลืมแก้ค่าจริง!');
}

// ============================================
// RATE LIMITING - ป้องกัน spam
// ============================================
function checkRateLimit(userId) {
  const cache = CacheService.getScriptCache();
  const key = 'rate_' + userId;
  const count = cache.get(key);
  
  if (count && parseInt(count) > 10) {
    console.warn('Rate limit exceeded for user:', userId);
    return false;
  }
  
  cache.put(key, count ? String(parseInt(count) + 1) : '1', 3600);
  return true;
}

// ============================================
// INPUT VALIDATION
// ============================================
function validateMessageId(messageId) {
  if (!messageId || typeof messageId !== 'string') return false;
  if (messageId.length < 10 || messageId.length > 50) return false;
  return /^[a-zA-Z0-9_-]+$/.test(messageId);
}

function validateReplyToken(replyToken) {
  if (!replyToken || typeof replyToken !== 'string') return false;
  return replyToken.length > 20;
}

// ============================================
// VERIFY LINE SIGNATURE
// ============================================
function verifyLineSignature(body, signature) {
  if (!signature) return false;
  
  const config = getConfig();
  if (!config.LINE_CHANNEL_SECRET) {
    console.warn('⚠️ LINE_CHANNEL_SECRET not set - skipping verification');
    return true;
  }
  
  const crypto = Utilities.computeHmacSha256Signature(
    Utilities.newBlob(body).setContentType('text/plain'),
    config.LINE_CHANNEL_SECRET
  );
  const base64Hash = Utilities.base64Encode(crypto);
  
  return base64Hash === signature;
}

// ============================================
// MAIN WEBHOOK
// ============================================
function doPost(e) {
  try {
    // LINE ส่ง GET request เพื่อ verify webhook
    if (!e.postData || !e.postData.contents) {
      return ContentService.createTextOutput('OK')
        .setMimeType(ContentService.MimeType.TEXT);
    }
    
    const body = e.postData.contents;
    const signature = e.parameter['X-Line-Signature'];
    
    // Verify signature
    if (!verifyLineSignature(body, signature)) {
      console.error('Invalid LINE signature');
      return ContentService.createTextOutput('Forbidden')
        .setMimeType(ContentService.MimeType.TEXT);
    }
    
    const data = JSON.parse(body);
    const events = data.events || [];
    
    if (events.length === 0) {
      return ContentService.createTextOutput('OK')
        .setMimeType(ContentService.MimeType.TEXT);
    }
    
    const event = events[0];
    
    // Validate event structure
    if (!event.message || !event.message.id) {
      console.error('Invalid event structure');
      return ContentService.createTextOutput('OK')
        .setMimeType(ContentService.MimeType.TEXT);
    }
    
    // รองรับแค่ message type = image
    if (event.message.type !== 'image') {
      return ContentService.createTextOutput('OK')
        .setMimeType(ContentService.MimeType.TEXT);
    }
    
    const lineUserId = event.source.userId;
    const replyToken = event.replyToken;
    const messageId = event.message.id;
    const groupId = event.source.groupId || '';
    
    // Input validation
    if (!validateMessageId(messageId) || !validateReplyToken(replyToken)) {
      console.error('Invalid messageId or replyToken format');
      return ContentService.createTextOutput('OK')
        .setMimeType(ContentService.MimeType.TEXT);
    }
    
    // Rate limiting
    if (!checkRateLimit(lineUserId)) {
      replyToLine(replyToken, '⚠️ ส่งบ่อยเกินไป กรุณารอสักครู่');
      return ContentService.createTextOutput('OK')
        .setMimeType(ContentService.MimeType.TEXT);
    }
    
    // Duplicate guard
    if (checkDuplicate(messageId)) {
      console.log('Duplicate message skipped:', messageId);
      return ContentService.createTextOutput('OK')
        .setMimeType(ContentService.MimeType.TEXT);
    }
    
    // Download image from LINE
    const imageData = downloadLineImage(messageId);
    if (!imageData) {
      replyToLine(replyToken, '❌ ดาวน์โหลดรูปไม่ได้ กรุณาลองใหม่');
      return ContentService.createTextOutput('Error');
    }
    
    // ==== OCR FIRST - ก่อน upload ====
    const ocrResult = ocrWithGemini(imageData);
    
    if (!ocrResult || !ocrResult.total || ocrResult.total <= 0) {
      console.error('OCR failed or invalid total:', ocrResult);
      replyToLine(replyToken, '❌ ไม่สามารถอ่านยอดได้ กรุณาถ่ายรูปใหม่');
      return ContentService.createTextOutput('Error');
    }
    
    // Upload to Google Drive เฉพาะเมื่อ OCR สำเร็จ
    const driveResult = uploadToDrive(imageData, messageId);
    
    // Save to Google Sheets
    const saveResult = saveToSheets(ocrResult, lineUserId, groupId, driveResult.imageUrl, messageId);
    
    // Reply success เฉพาะเมื่อบันทึกสำเร็จ
    if (!saveResult) {
      replyToLine(replyToken, '❌ บันทึกไม่สำเร็จ กรุณาลองใหม่');
      return ContentService.createTextOutput('Error');
    }
    
    const message = `✅ บันทึกแล้ว
📅 วันที่: ${ocrResult.date}
🏪 ร้าน: ${ocrResult.store}
💰 ยอด: ฿${ocrResult.total}
📂 หมวด: ${ocrResult.category}
🖼️ ดูรูป: ${driveResult.imageUrl}`;
    
    replyToLine(replyToken, message);
    
    return ContentService.createTextOutput('OK')
      .setMimeType(ContentService.MimeType.TEXT);
    
  } catch (error) {
    console.error('Error in doPost:', error);
    return ContentService.createTextOutput('Error')
      .setMimeType(ContentService.MimeType.TEXT);
  }
}

// ============================================
// DUPLICATE CHECK (persistent)
// ============================================
function checkDuplicate(messageId) {
  const cache = CacheService.getScriptCache();
  const key = 'processed_' + messageId;
  const exists = cache.get(key);
  
  if (exists) {
    return true;
  }
  
  // Cache for 24 hours
  cache.put(key, '1', 86400);
  return false;
}

// ============================================
// DOWNLOAD IMAGE FROM LINE API
// ============================================
function downloadLineImage(messageId) {
  const config = getConfig();
  const url = `https://api-data.line.me/v2/bot/message/${messageId}/content`;
  
  const response = UrlFetchApp.fetch(url, {
    method: 'get',
    headers: {
      'Authorization': 'Bearer ' + config.LINE_ACCESS_TOKEN
    },
    muteHttpExceptions: true
  });
  
  if (response.getResponseCode() !== 200) {
    console.error('Failed to download image:', response.getResponseCode());
    return null;
  }
  
  return {
    data: response.getContent(),
    contentType: response.getHeaders()['Content-Type'] || 'image/jpeg'
  };
}

// ============================================
// OCR WITH GEMINI (v1.2 - prompt สั้นลง)
// ============================================
function ocrWithGemini(imageData) {
  const config = getConfig();
  const url = `https://generativelanguage.googleapis.com/v1beta/models/${config.GEMINI_MODEL}:generateContent?key=${config.GEMINI_API_KEY}`;
  
  const prompt = `อ่านรูปบิล/สลิป/ใบเสร็จ ส่ง JSON: {"date":"YYYY-MM-DD","store":"ชื่อร้าน","total":จำนวน,"category":"หมวด"}
ถ้าอ่านไม่ได้ให้ total=0 ถ้าไม่มีวันที่ใช้วันนี้`;

  const base64Data = Utilities.base64Encode(imageData.data);
  
  const requestBody = {
    contents: {
      parts: [
        {
          inlineData: {
            mimeType: imageData.contentType,
            data: base64Data
          }
        },
        { text: prompt }
      ]
    },
    generationConfig: {
      responseMimeType: 'application/json',
      temperature: 0.1
    }
  };
  
  // Retry logic - ลอง 2 ครั้ง
  let lastError;
  for (let attempt = 1; attempt <= 2; attempt++) {
    const response = UrlFetchApp.fetch(url, {
      method: 'post',
      headers: { 'Content-Type': 'application/json' },
      payload: JSON.stringify(requestBody),
      muteHttpExceptions: true
    });
    
    if (response.getResponseCode() !== 200) {
      lastError = 'Gemini API error: ' + response.getResponseCode();
      console.warn('Attempt', attempt, 'failed:', lastError);
      continue;
    }
    
    try {
      const result = JSON.parse(response.getContentText());
      const text = result.candidates?.[0]?.content?.parts?.[0]?.text;
      
      if (!text) return null;
      
      const cleanedText = text.replace(/```json\n?/g, '').replace(/```\n?/g, '').trim();
      const jsonMatch = cleanedText.match(/\{[\s\S]*\}/);
      
      if (!jsonMatch) {
        lastError = 'No JSON in response';
        continue;
      }
      
      const parsed = JSON.parse(jsonMatch[0]);
      
      // Null safety
      parsed.date = parsed.date || new Date().toISOString().split('T')[0];
      parsed.store = parsed.store || '-';
      parsed.total = parseFloat(parsed.total) || 0;
      parsed.category = parsed.category || 'อื่นๆ';
      
      if (typeof parsed.total !== 'number' || parsed.total <= 0) {
        lastError = 'Invalid total: ' + parsed.total;
        continue;
      }
      
      return parsed;
      
    } catch (err) {
      lastError = 'Parse error: ' + err.message;
      console.warn('Attempt', attempt, 'parse failed:', lastError);
    }
  }
  
  console.error('All OCR attempts failed:', lastError);
  return null;
}

// ============================================
// SAVE TO GOOGLE SHEETS
// ============================================
function saveToSheets(data, lineUserId, groupId, imageUrl, messageId) {
  const config = getConfig();
  
  try {
    const ss = SpreadsheetApp.openById(config.SPREADSHEET_ID);
    const sheet = ss.getSheetByName(config.SHEET_NAME) || ss.getSheets()[0];
    
    // Detect document type
    let docType = 'บิล';
    if (config.MAIN_TRANSFER_USER_ID && lineUserId === config.MAIN_TRANSFER_USER_ID) {
      docType = 'ฝากเงิน';
    }
    
    const now = new Date();
    const dueDate = new Date(now);
    dueDate.setDate(dueDate.getDate() + 15);
    
    const row = [
      data.date || now.toISOString().split('T')[0],
      lineUserId,
      groupId,
      docType,
      data.store || '',
      data.items ? JSON.stringify(data.items) : '',
      data.total || 0,
      dueDate.toISOString().split('T')[0],
      data.category || 'อื่นๆ',
      imageUrl,
      'รอจ่าย'
    ];
    
    sheet.appendRow(row);
    return true;
    
  } catch (error) {
    console.error('saveToSheets failed:', error);
    return false;
  }
}

// ============================================
// UPLOAD TO GOOGLE DRIVE
// ============================================
function uploadToDrive(imageData, messageId) {
  const config = getConfig();
  
  // Filename with random string
  const timestamp = new Date().toISOString().replace(/[:.]/g, '-').split('T')[0];
  const randomStr = Math.random().toString(36).substring(2, 6);
  const ext = imageData.contentType === 'image/png' ? 'png' : 'jpg';
  const filename = `${timestamp}_${messageId}_${randomStr}.${ext}`;
  
  try {
    const folder = DriveApp.getFolderById(config.DRIVE_FOLDER_ID);
    const blob = Utilities.newBlob(imageData.data, imageData.contentType, filename);
    const file = folder.createFile(blob);
    file.setSharing(DriveApp.Access.ANYONE_WITH_LINK, DriveApp.Permission.VIEW);
    
    return {
      fileId: file.getId(),
      imageUrl: file.getUrl()
    };
  } catch (error) {
    console.error('uploadToDrive failed:', error);
    return {
      fileId: null,
      imageUrl: ''
    };
  }
}

// ============================================
// REPLY TO LINE
// ============================================
function replyToLine(replyToken, message) {
  const config = getConfig();
  
  if (!config.LINE_ACCESS_TOKEN) {
    console.error('LINE_ACCESS_TOKEN not configured');
    return false;
  }
  
  const url = 'https://api.line.me/v2/bot/message/reply';
  
  const payload = {
    replyToken: replyToken,
    messages: [{
      type: 'text',
      text: message
    }]
  };
  
  const response = UrlFetchApp.fetch(url, {
    method: 'post',
    headers: {
      'Content-Type': 'application/json',
      'Authorization': 'Bearer ' + config.LINE_ACCESS_TOKEN
    },
    payload: JSON.stringify(payload),
    muteHttpExceptions: true
  });
  
  return response.getResponseCode() === 200;
}

// ============================================
// DOGET - สำหรับทดสอบ
// ============================================
function doGet(e) {
  const config = getConfig();
  const status = config.LINE_ACCESS_TOKEN ? '✅ Configured' : '❌ Not configured';
  
  return ContentService.createTextOutput(`LINE OCR Pipeline v1.2\nStatus: ${status}`)
    .setMimeType(ContentService.MimeType.TEXT);
}

// ============================================
// SETUP GUIDE
// ============================================
/*
STEP 1: แก้ค่าใน setupConfig()
1. ไปที่ https://script.google.com
2. เปิด Project
3. แก้ค่าตรงนี้ใน setupConfig():
   - LINE_ACCESS_TOKEN
   - LINE_CHANNEL_SECRET
   - GEMINI_API_KEY
4. รัน setupConfig() → Authorize

STEP 2: Deploy
1. Deploy → New deployment → Web App
2. Execute as: Me, Who has access: Anyone
3. Copy URL

STEP 3: ตั้ง LINE Webhook
1. LINE Developers Console → Messaging API
2. ใส่ Web App URL → Enable Webhook

STEP 4: ทดสอบ
ส่งรูปบิลใน LINE

---

v1.2 Changes:
- Remove hardcoded secrets from setup
- Add LINE_CHANNEL_SECRET
- OCR before upload (not after)
- Check saveToSheets before reply
- CacheService for persistent duplicate guard
- Rate limiting
- Input validation
- Retry logic
- Shorter prompt
- Random string in filename
*/