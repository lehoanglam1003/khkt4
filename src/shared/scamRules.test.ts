import test from 'node:test';
import assert from 'node:assert/strict';
import {
  analyzeReceiptConsistency,
  classifyChatAlertLevel,
  detectEmergencyTransferScam,
  detectFamilyImpersonationTrigger,
  detectImpersonation,
  detectLiveCallRisk,
  evaluateRuleBasedMessage,
  extractEntitiesFromText,
  inspectUrlHeuristics,
  isOfficialCarrierPromotion,
  isShortenedOrApkUrl,
  mergeImageScanSignals,
  normalizeDialablePhone,
  normalizePhone,
  stripDiacritics,
} from './scamRules.ts';
import {
  EXTENDED_VIETNAMESE_BENCHMARK_CASES,
  runBenchmarkEvaluation,
} from './benchmarkSuite.ts';
import type { TrustedContact } from '../types/safeai.ts';

test('stripDiacritics removes Vietnamese tones and converts đ', () => {
  assert.equal(stripDiacritics('Công An Điện Lực Đắk Lắk'), 'cong an dien luc dak lak');
});

test('normalizePhone converts +84 to 0 prefix', () => {
  assert.equal(normalizePhone('+84 912-345-678'), '0912345678');
  assert.equal(normalizePhone('0987 654 321'), '0987654321');
});

test('isOfficialCarrierPromotion allows safe VinaPhone promo and rejects OTP requests', () => {
  assert.equal(
    isOfficialCarrierPromotion('VinaPhone khuyen mai nap the tai https://khuyenmai.vinaphone.com.vn/uu-dai'),
    true
  );
  assert.equal(
    isOfficialCarrierPromotion('VinaPhone khuyen mai nap the tai https://vinaphone.com.vn, vui long doc ma OTP'),
    false
  );
  assert.equal(
    isOfficialCarrierPromotion('VinaPhone khuyen mai tai https://vinaphone-tangqua.xyz'),
    false
  );
});

test('inspectUrlHeuristics flags lookalike bank domains, APK payloads, and allows official domains', () => {
  const fake = inspectUrlHeuristics('https://vietcombank-xacthuc.xyz/login');
  assert.equal(fake.status, 'danger');

  const apk = inspectUrlHeuristics('https://update-app.site/dichvucong.apk');
  assert.equal(apk.status, 'danger');

  const shortFlag = isShortenedOrApkUrl('https://bit.ly/nhan-qua');
  assert.equal(shortFlag.isShortened, true);

  const official = inspectUrlHeuristics('https://vcbdigibank.vietcombank.com.vn');
  assert.equal(official.status, 'safe_signal');
});

test('analyzeReceiptConsistency catches fake disbursement fee contradictions', () => {
  const result = analyzeReceiptConsistency(
    'Vietcombank: Chuyển khoản thành công 15,000,000 VND. Vui lòng nạp thêm 1.500.000đ phí giải ngân.'
  );
  assert.equal(result.isReceiptLike, true);
  assert.equal(result.detectedBank, 'Vietcombank');
  assert.ok(result.anomalies.length >= 1);
});

test('detectLiveCallRisk flags critical phone scam scripts immediately', () => {
  const red = detectLiveCallRisk('Tôi là công an điều tra, đọc mã OTP để chuyển tiền vào tài khoản an toàn');
  assert.equal(red.level, 'red');
  assert.ok(red.matchedTriggers.length >= 2);
});

test('detectFamilyImpersonationTrigger triggers family challenge phrase prompt', () => {
  assert.equal(
    detectFamilyImpersonationTrigger('Mẹ ơi con đây, con bị mất điện thoại nên chuyển gấp 3 triệu nhé'),
    true
  );
});

test('detectImpersonation upgrades alert to red when blocked contact matches', () => {
  const contacts: TrustedContact[] = [
    { id: '1', label: 'So lua dao gia danh', identifier: '0999888777', kind: 'blocked', createdAt: '2026-01-01' },
  ];
  const check = detectImpersonation('Goi ngay 0999 888 777 de xac nhan', contacts);
  assert.equal(check.matchedBlocked.length, 1);

  const merged = mergeImageScanSignals(
    {
      alertLevel: 'orange',
      scamType: 'Tin nhắn nghi ngờ',
      confidence: 'medium',
      summary: 'Cần kiểm tra thêm',
      visualEvidence: [],
      extractedText: 'Goi ngay 0999 888 777',
      extractedEntities: { urls: [], phones: [], bankAccounts: [], qrPayload: '' },
      actionSteps: ['Không gọi lại số lạ'],
      reply: 'Cần kiểm tra thêm',
    },
    '',
    contacts
  );
  assert.equal(merged.alertLevel, 'red');
  assert.ok(merged.impersonationWarning?.includes('DANH SÁCH ĐEN'));
});

test('mergeImageScanSignals escalates to red when decoded QR contains lookalike bank domain', () => {
  const merged = mergeImageScanSignals(
    {
      alertLevel: 'orange',
      scamType: 'Ảnh chứa mã QR',
      confidence: 'medium',
      summary: 'Ảnh có mã QR cần kiểm tra.',
      visualEvidence: [],
      extractedText: 'Quét mã để cập nhật sinh trắc học',
      extractedEntities: { urls: [], phones: [], bankAccounts: [], qrPayload: '' },
      actionSteps: ['Không quét mã lạ'],
      reply: 'Ảnh có mã QR cần kiểm tra.',
    },
    'https://bidv-capnhat-cccd.vip/verify',
    []
  );
  assert.equal(merged.alertLevel, 'red');
  assert.ok(merged.extractedEntities.urls.includes('https://bidv-capnhat-cccd.vip/verify'));
});

test('extractEntitiesFromText extracts URLs, phones, and bank account numbers separately', () => {
  const entities = extractEntitiesFromText(
    'Chuyen vao STK 102938475612 hoac goi 0912 345 678 tai https://example.vn/pay',
    ''
  );
  assert.deepEqual(entities.phones, ['0912345678']);
  assert.deepEqual(entities.bankAccounts, ['102938475612']);
  assert.deepEqual(entities.urls, ['https://example.vn/pay']);
});

test('Vietnamese anti-scam benchmark achieves 100% accuracy and 0% false positive rate on standard suite', () => {
  const report = runBenchmarkEvaluation();
  assert.equal(report.total, 12);
  assert.equal(report.recall, 100);
  assert.equal(report.falsePositiveRate, 0);
  assert.equal(report.accuracy, 100);
});

test('classifyChatAlertLevel assigns red, orange, and green levels accurately for AI chat replies', () => {
  assert.equal(
    classifyChatAlertLevel('Có người gọi xưng công an bảo tôi ra tòa, tôi phải làm sao?', ''),
    'red'
  );
  assert.equal(
    classifyChatAlertLevel('Làm sao phân biệt ảnh chuyển khoản thật và ảnh cắt ghép?', ''),
    'orange'
  );
  assert.equal(
    classifyChatAlertLevel('Tôi lỡ bấm vào đường link lạ rồi thì cần làm gì ngay?', ''),
    'orange'
  );
  assert.equal(
    classifyChatAlertLevel('Cháu ơi sáng nay bác kiểm tra tin nhắn thế nào cho an toàn?', 'Cháu chào Ông/Bà!'),
    'green'
  );
});

test('detectEmergencyTransferScam and evaluateRuleBasedMessage flag school/hospital emergency transfer scams as red without duplicate warning text', () => {
  const scamMessage =
    'Alo Bác ơi, cháu là thầy giáo cháu An. Cháu An bị ngã cầu thang trường học chấn thương sọ não, đang cấp cứu tại BV Chợ Rẫy. Bác chuyển gấp 20 triệu vào STK 1029384756 (Vietinbank - Le Van C) để bác sĩ mổ gấp!';

  const emergencyCheck = detectEmergencyTransferScam(scamMessage);
  assert.equal(emergencyCheck.triggered, true);
  assert.equal(emergencyCheck.isTeacherOrMedical, true);

  const result = evaluateRuleBasedMessage(scamMessage, '', []);
  assert.equal(result.alertLevel, 'red');
  assert.equal(result.familyChallengeTriggered, true);
  assert.ok(result.extractedEntities.bankAccounts.includes('1029384756'));

  if (result.impersonationWarning) {
    const occurrences = result.reply.split(result.impersonationWarning).length - 1;
    assert.equal(occurrences, 1, 'impersonationWarning must never appear twice in reply');
  }

  const liveRisk = detectLiveCallRisk(scamMessage);
  assert.equal(liveRisk.level, 'red');
});

test('mergeImageScanSignals never duplicates impersonationWarning inside reply when escalating green to orange', () => {
  const merged = mergeImageScanSignals(
    {
      alertLevel: 'green',
      scamType: 'Nội dung chưa thấy dấu hiệu lừa đảo',
      confidence: 'medium',
      summary: 'Nội dung trông hợp lý và chưa ghi nhận dấu hiệu thúc ép hoặc đòi thông tin nhạy cảm.',
      visualEvidence: [],
      extractedText: 'Xin chào, đây là thông báo từ Vietinbank.',
      extractedEntities: { urls: [], phones: [], bankAccounts: [], qrPayload: '' },
      actionSteps: ['Kiểm tra qua ứng dụng chính thức', 'Kiểm tra qua ứng dụng chính thức'],
      reply: '',
    },
    '',
    []
  );

  assert.equal(merged.alertLevel, 'orange');
  assert.ok(merged.impersonationWarning);
  const occurrences = merged.reply.split(merged.impersonationWarning!).length - 1;
  assert.equal(occurrences, 1, 'impersonationWarning must appear exactly once in reply');
  assert.equal(merged.actionSteps.length, 1, 'duplicate actionSteps should be deduplicated');
});

test('evaluateRuleBasedMessage extracts Markdown-wrapped URLs and flags fake SIM-lock TTI/VNeID SMS as red', () => {
  const sms =
    '[TB] So thue bao 0912xxx890 se bi khoa 2 chieu sau 2 gio do chua chuan hoa TTI. Vui long truy cap [http://sim-chuanhoa-vneid.com](http://sim-chuanhoa-vneid.com) de cap nhat ngay, tranh bi thu hoi.';

  const result = evaluateRuleBasedMessage(sms, '', []);
  assert.equal(result.alertLevel, 'red');
  assert.deepEqual(result.extractedEntities.urls, ['http://sim-chuanhoa-vneid.com']);
  assert.equal(classifyChatAlertLevel(sms, result.reply), 'red');
});

test('evaluateRuleBasedMessage and mergeImageScanSignals flag app-download + 200K cash gift SMS with line-wrapped .link URL as red', () => {
  const sms =
    '+84 91 5953277\nTai ngay app nay de duoc tang ngay 200K, tim hieu uu dai noi bat cung ban be Truy cap tai day: https://\nebuzoz.365best.link';

  const result = evaluateRuleBasedMessage(sms, '', []);
  assert.equal(result.alertLevel, 'red');
  assert.ok(result.extractedEntities.urls.includes('https://ebuzoz.365best.link'));
  assert.ok(result.extractedEntities.phones.includes('0915953277'));
  assert.equal(inspectUrlHeuristics('https://ebuzoz.365best.link').status, 'danger');
  assert.equal(classifyChatAlertLevel(sms, result.reply), 'red');

  const escalatedFromGreenAi = mergeImageScanSignals(
    {
      alertLevel: 'green',
      scamType: 'Nội dung chưa thấy dấu hiệu lừa đảo',
      confidence: 'medium',
      summary: 'Nội dung trông hợp lý và chưa ghi nhận dấu hiệu thúc ép hoặc đòi thông tin nhạy cảm.',
      visualEvidence: [],
      extractedText: sms,
      extractedEntities: { urls: [], phones: [], bankAccounts: [], qrPayload: '' },
      actionSteps: [],
      reply: '',
    },
    '',
    []
  );
  assert.equal(escalatedFromGreenAi.alertLevel, 'red');
});

test('normalizeDialablePhone cleans invisible Unicode marks, spaces, punctuation, and +84/840 prefixes', () => {
  assert.equal(normalizeDialablePhone('+84 912-345-678'), '0912345678');
  assert.equal(normalizeDialablePhone('\u202a+84 0912 345 678\u202c'), '0912345678');
  assert.equal(normalizeDialablePhone('84912345678'), '0912345678');
  assert.equal(normalizeDialablePhone('0912.345.678'), '0912345678');
  assert.equal(normalizeDialablePhone('113'), '113');
  assert.equal(normalizeDialablePhone('\u200B\uFEFF   '), '');
});

test('20-case Risk & Safe Vietnamese SMS training suite achieves 100% accuracy across both rule evaluation and chat classifier', () => {
  const report = runBenchmarkEvaluation(EXTENDED_VIETNAMESE_BENCHMARK_CASES);
  assert.equal(report.total, 20);
  assert.equal(report.recall, 100);
  assert.equal(report.falsePositiveRate, 0);
  assert.equal(report.accuracy, 100);

  for (const c of EXTENDED_VIETNAMESE_BENCHMARK_CASES) {
    const evalRes = evaluateRuleBasedMessage(c.text, '', []);
    assert.equal(
      classifyChatAlertLevel(c.text, evalRes.reply),
      c.expectedLevel,
      `Chat classifier mismatch for ${c.id} (${c.label})`
    );
  }
});


