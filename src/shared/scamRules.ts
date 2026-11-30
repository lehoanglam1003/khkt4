import { evaluateVietQrRisk, parseVietQrPayload } from './vietqrParser.ts';
import type {
  AlertLevel,
  BoundingBox,
  ExtractedEntities,
  ReceiptForensics,
  ScanResult,
  TrustedContact,
  VietQrInfo,
} from '../types/safeai.ts';

export const IMPERSONATION_TERMS = [
  'cong an', 'canh sat', 'toa an', 'vien kiem sat', 'bo cong an',
  'ngan hang', 'vietcombank', 'techcombank', 'bidv', 'agribank', 'vietinbank',
  'mbbank', 'vpbank', 'sacombank', 'tpbank', 'shb', 'acb',
  'bao hiem xa hoi', 'bhxh', 'thue', 'dien luc', 'evn', 'buu dien',
  'viettel', 'vinaphone', 'mobifone', 'vietnamobile',
  'benh vien', 'cong chung', 'dang kiem', 'ho chieu', 'xuat nhap canh',
  'chuyen tien', 'otp', 'ma xac thuc', 'mat khau', 'tai khoan bi khoa',
  'cccd', 'can cuoc', 'dinh danh',
] as const;

export const OFFICIAL_CARRIER_DOMAINS = ['vnpt.com.vn', 'vinaphone.com.vn'] as const;

export const OFFICIAL_BANK_DOMAINS = [
  'vietcombank.com.vn',
  'techcombank.com',
  'techcombank.com.vn',
  'bidv.com.vn',
  'agribank.com.vn',
  'vietinbank.vn',
  'mbbank.com.vn',
  'vpbank.com.vn',
  'acb.com.vn',
  'tpb.vn',
  'sacombank.com.vn',
  'dichvucong.gov.vn',
  'bocongan.gov.vn',
] as const;

export const URL_SHORTENER_HOSTS = [
  'bit.ly',
  'tinyurl.com',
  't.co',
  'goo.gl',
  'rebrand.ly',
  'is.gd',
  'cutt.ly',
  'shorturl.at',
  'bom.so',
  's.net.vn',
] as const;

export function stripDiacritics(value: string): string {
  return (value || '')
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/đ/g, 'd');
}

export function normalizePhone(value: string): string {
  const digits = (value || '').replace(/\D/g, '');
  if (digits.startsWith('84') && digits.length >= 11) {
    return '0' + digits.slice(2);
  }
  return digits;
}

export function normalizeDialablePhone(value: string): string {
  const cleaned = (value || '')
    .replace(/[\u200B-\u200F\u202A-\u202E\uFEFF\s().-]/g, '')
    .replace(/[^\d+]/g, '');
  if (!cleaned) return '';

  const digits = cleaned.replace(/\D/g, '');
  if (!digits) return '';

  // Handle +840xxxxxxxxx or 840xxxxxxxxx (extra leading 0 after country code)
  if (digits.startsWith('840') && digits.length >= 12) {
    return '0' + digits.slice(3);
  }
  // Handle +84xxxxxxxxx or 84xxxxxxxxx (standard VN 9-10 digits after 84)
  if (digits.startsWith('84') && digits.length >= 11) {
    return '0' + digits.slice(2);
  }
  if (cleaned.startsWith('+') && !cleaned.startsWith('+84')) {
    return `+${digits}`;
  }
  return digits;
}

export function normalizeLookupUrl(raw: string): { valid: boolean; normalized: string; hostname: string } {
  const trimmed = (raw || '').trim().replace(/[.,;:!?)\]}]+$/, '');
  if (!trimmed) return { valid: false, normalized: '', hostname: '' };
  const withScheme = /^https?:\/\//i.test(trimmed) ? trimmed : `https://${trimmed}`;
  try {
    const parsed = new URL(withScheme);
    if (!parsed.hostname || !parsed.hostname.includes('.')) {
      return { valid: false, normalized: '', hostname: '' };
    }
    parsed.hash = '';
    return { valid: true, normalized: parsed.toString(), hostname: parsed.hostname.toLowerCase() };
  } catch {
    return { valid: false, normalized: '', hostname: '' };
  }
}

export function extractEntitiesFromText(text: string, qrPayload = ''): ExtractedEntities {
  const raw = `${text || ''}\n${qrPayload || ''}`;
  const joinedRaw = raw.replace(/(https?:\/\/)\s+([a-z0-9.-]+\.[a-z]{2,})/gi, '$1$2');

  const explicitUrlMatches = joinedRaw.match(/https?:\/\/[^\s<>"'\]()]+/gi) ?? [];
  const bareDomainMatches = Array.from(
    joinedRaw.matchAll(
      /(?:^|[\s:(>\[])((?:[a-z0-9-]+\.)+(?:com(?:\.vn)?|net(?:\.vn)?|org(?:\.vn)?|edu\.vn|gov\.vn|vn|xyz|top|click|vip|loan|club|shop|icu|cc|tk|link|site|online|live|buzz|work|win|bet|fun|cfd|sbs|pro|info|store|space|cloud|app|io|me|ly)(?:\/[^\s<>"'\]()]*)?)/gi
    )
  ).map((m) => m[1]);

  const normalizedExplicit = explicitUrlMatches
    .map((u) => u.replace(/[.,;:!?)\]}]+$/, ''))
    .filter((u) => u.length >= 10);

  const combinedUrls = [...normalizedExplicit];
  for (const bare of bareDomainMatches) {
    const cleanBare = bare.replace(/[.,;:!?)\]}]+$/, '');
    if (cleanBare.length < 4) continue;
    const bareLower = cleanBare.toLowerCase();
    const alreadyCovered = combinedUrls.some((existing) =>
      existing.toLowerCase().includes(bareLower)
    );
    if (!alreadyCovered) {
      combinedUrls.push(`https://${cleanBare}`);
    }
  }

  const urls = Array.from(new Set(combinedUrls)).slice(0, 8);

  const phoneMatches =
    raw.match(/(?:^|[\s:(])((?:\+?84[\s.-]?|0)[235789](?:[\s.-]?\d){7,9})\b/g) ?? [];
  const phones = Array.from(
    new Set(phoneMatches.map(normalizePhone).filter((p) => p.length >= 9 && p.length <= 11))
  ).slice(0, 8);

  const accountMatches = raw.match(/\b\d{8,16}\b/g) ?? [];
  const phoneSet = new Set(phones);
  const bankAccounts = Array.from(
    new Set(accountMatches.filter((acc) => !phoneSet.has(acc) && !phoneSet.has(normalizePhone(acc))))
  ).slice(0, 6);

  return {
    urls,
    phones,
    bankAccounts,
    qrPayload: (qrPayload || '').trim(),
  };
}

export function isOfficialCarrierPromotion(message: string): boolean {
  const normalized = stripDiacritics(message);
  const urls = (message || '').match(/https?:\/\/[^\s<>"'\]()]+/gi) ?? [];
  if (urls.length === 0) return false;
  if (!normalized.includes('vinaphone') && !normalized.includes('vnpt')) return false;
  if (!['khuyen mai', 'chuong trinh', 'tham gia'].some((kw) => normalized.includes(kw))) {
    return false;
  }

  for (const candidate of urls) {
    const parsed = normalizeLookupUrl(candidate);
    if (!parsed.valid) return false;
    const isOfficial = OFFICIAL_CARRIER_DOMAINS.some(
      (domain) => parsed.hostname === domain || parsed.hostname.endsWith(`.${domain}`)
    );
    if (!isOfficial) return false;
  }

  const highRiskRequests = [
    'otp', 'mat khau', 'ma xac thuc', 'ma pin', 'chuyen khoan',
    'tai khoan ca nhan', 'dong phi', 'phi nhan qua', 'phi rut tien',
    'giai ngan', 'nap tien de rut', 'nap tien truoc de nhan',
    'nap tien de mo khoa', 'bao dam loi nhuan',
  ];
  return !highRiskRequests.some((term) => normalized.includes(term));
}

export interface ImpersonationCheck {
  matchedTrusted: TrustedContact[];
  matchedBlocked: TrustedContact[];
  impersonationTerms: string[];
  warning: string;
}

export function detectImpersonation(message: string, contacts: TrustedContact[]): ImpersonationCheck {
  const normalized = stripDiacritics(message);
  const digitsOnly = (message || '').replace(/\D/g, '');
  const matchedTrusted: TrustedContact[] = [];
  const matchedBlocked: TrustedContact[] = [];

  for (const contact of contacts) {
    const labelNorm = stripDiacritics(contact.label).trim();
    const idDigits = (contact.identifier || '').replace(/\D/g, '');
    const foundByLabel = labelNorm.length >= 3 && normalized.includes(labelNorm);
    const foundByDigits = idDigits.length >= 9 && digitsOnly.includes(idDigits);
    if (!foundByLabel && !foundByDigits) continue;
    if (contact.kind === 'blocked') {
      matchedBlocked.push(contact);
    } else {
      matchedTrusted.push(contact);
    }
  }

  const impersonationTerms = IMPERSONATION_TERMS.filter((term) => normalized.includes(term));
  let warning = '';

  if (matchedBlocked.length > 0) {
    const names = matchedBlocked.map((c) => c.label).join(', ');
    warning = `Nội dung trùng với mục trong DANH SÁCH ĐEN của Ông/Bà (${names}). Tuyệt đối không làm theo, không chuyển tiền và không cung cấp mã xác thực.`;
  } else if (impersonationTerms.length > 0 && matchedTrusted.length === 0) {
    warning =
      'Nội dung nhắc tới đơn vị/cơ quan uy tín hoặc giao dịch nhạy cảm nhưng KHÔNG khớp danh bạ đáng tin của Ông/Bà. Hãy tự gọi lại bằng số chính thức đã lưu.';
  }

  return { matchedTrusted, matchedBlocked, impersonationTerms, warning };
}

export function analyzeReceiptConsistency(text: string): ReceiptForensics {
  const normalized = stripDiacritics(text);
  const receiptMarkers = [
    'chuyen khoan thanh cong',
    'bien lai',
    'ma giao dich',
    'so tham chieu',
    'tai khoan thu huong',
    'ngay giao dich',
    'vnd',
  ];
  const isReceiptLike = receiptMarkers.filter((m) => normalized.includes(m)).length >= 2;

  const bankCatalog: [string, string][] = [
    ['vietcombank', 'Vietcombank'],
    ['techcombank', 'Techcombank'],
    ['bidv', 'BIDV'],
    ['agribank', 'Agribank'],
    ['vietinbank', 'VietinBank'],
    ['mbbank', 'MB Bank'],
    ['acb', 'ACB'],
    ['vpbank', 'VPBank'],
    ['tpbank', 'TPBank'],
  ];
  const foundBank = bankCatalog.find(([kw]) => normalized.includes(kw))?.[1] ?? '';

  const anomalies: string[] = [];
  if (isReceiptLike || normalized.includes('chuyen khoan thanh cong')) {
    if (
      normalized.includes('chuyen khoan thanh cong') &&
      ['nap them', 'phi giai ngan', 'phi mo khoa', 'dong phi', 'dat coc'].some((t) =>
        normalized.includes(t)
      )
    ) {
      anomalies.push(
        'Mâu thuẫn nội dung: Biên lai báo "Chuyển khoản thành công" nhưng lại yêu cầu nạp thêm phí hoặc đặt cọc để nhận tiền.'
      );
    }
    if (normalized.includes('chuyen nham') && normalized.includes('chuyen tra')) {
      anomalies.push(
        'Dấu hiệu bẫy "chuyển nhầm tiền": Kẻ gian thường dùng ảnh biên lai chỉnh sửa rồi thúc giục chuyển trả vào tài khoản khác.'
      );
    }
    if (!/\b(?:ft|tf|ref|gd|trace)\w{4,}/i.test(normalized) && !/\b\d{6,}\b/.test(normalized)) {
      anomalies.push('Thiếu mã giao dịch / số tham chiếu chuẩn thường thấy trên biên lai ngân hàng.');
    }
  }

  return {
    isReceiptLike: isReceiptLike || anomalies.length > 0,
    detectedBank: foundBank,
    anomalies,
  };
}

export interface EmergencyTransferScamCheck {
  triggered: boolean;
  isTeacherOrMedical: boolean;
  evidence: string;
}

export function detectEmergencyTransferScam(text: string): EmergencyTransferScamCheck {
  const normalized = stripDiacritics(text);
  const entities = extractEntitiesFromText(text, '');

  const emergencySignals = [
    'cap cuu',
    'tai nan',
    'chan thuong',
    'nga cau thang',
    'mo gap',
    'phau thuat',
    'nhap vien',
    'nguy kich',
    'hon me',
    'benh vien',
    'bv ',
  ];
  const matchedEmergency = emergencySignals.filter((kw) => normalized.includes(kw));
  if (matchedEmergency.length === 0) {
    return { triggered: false, isTeacherOrMedical: false, evidence: '' };
  }

  const moneyTransferSignals = [
    'chuyen gap',
    'chuyen tien',
    'chuyen khoan',
    'vien phi',
    'dong tien',
    'dong phi',
    'tam ung',
    'stk',
    'so tai khoan',
  ];
  const hasMoneyKeyword = moneyTransferSignals.some((kw) => normalized.includes(kw));
  const hasAmountPhrase = /\b\d+(?:[.,]\d+)?\s*(?:trieu|tr|ty|ngan|nghin|vnd)\b/.test(normalized);
  const hasBankAccount = entities.bankAccounts.length > 0;

  if (!hasMoneyKeyword && !(hasAmountPhrase && hasBankAccount)) {
    return { triggered: false, isTeacherOrMedical: false, evidence: '' };
  }

  const teacherOrMedicalSignals = [
    'thay giao',
    'co giao',
    'hieu truong',
    'nha truong',
    'truong hoc',
    'bac si',
    'y ta',
  ];
  const isTeacherOrMedical = teacherOrMedicalSignals.some((kw) => normalized.includes(kw));
  const accNote = hasBankAccount ? ` vào STK ${entities.bankAccounts[0]}` : '';

  return {
    triggered: true,
    isTeacherOrMedical,
    evidence: isTeacherOrMedical
      ? `Xưng danh giáo viên/nhà trường hoặc bác sĩ báo tin cấp cứu/chấn thương và yêu cầu chuyển tiền gấp${accNote}.`
      : `Báo tin tai nạn/cấp cứu khẩn cấp và thúc ép chuyển tiền gấp${accNote}.`,
  };
}

export function detectFamilyImpersonationTrigger(text: string): boolean {
  if (detectEmergencyTransferScam(text).triggered) {
    return true;
  }
  const normalized = stripDiacritics(text);
  const familyRefs = [
    'con day',
    'chau day',
    'me oi',
    'bo oi',
    'ong oi',
    'ba oi',
    'bac oi',
    'nguoi nha',
    'mat dien thoai',
    'so moi',
  ];
  const urgentMoney = [
    'chuyen tien',
    'chuyen gap',
    'chuyen khoan',
    'muon tien',
    'vay gap',
    'dong tien',
    'vien phi',
    'mo gap',
    'tai nan',
    'cap cuu',
  ];
  return (
    familyRefs.some((f) => normalized.includes(f)) &&
    urgentMoney.some((u) => normalized.includes(u))
  );
}

export function detectLiveCallRisk(transcript: string): {
  level: AlertLevel;
  matchedTriggers: string[];
  alertHeadline: string;
} {
  if (isSelfProtectiveOtpOrAuthNotice(transcript)) {
    return {
      level: 'green',
      matchedTriggers: [],
      alertHeadline: 'Thông báo mã xác thực có cảnh báo không chia sẻ cho người khác.',
    };
  }
  const normalized = stripDiacritics(transcript);
  const emergencyCheck = detectEmergencyTransferScam(transcript);
  const policeCheck = detectPoliceOrLegalThreatScam(transcript);
  const criticalTriggers: [string, string][] = [
    ['cong an', 'Xưng danh Công an / cơ quan điều tra'],
    ['cuc csdt', 'Xưng danh Cục CSĐT / cơ quan công an'],
    ['csdt', 'Xưng danh cơ quan CSĐT'],
    ['vien kiem sat', 'Xưng danh Viện kiểm sát'],
    ['toa an', 'Xưng danh Tòa án / lệnh bắt'],
    ['ra toa', 'Đe dọa hầu tòa / lệnh triệu tập'],
    ['trieu tap', 'Dọa có giấy triệu tập'],
    ['lenh bat', 'Đe dọa có lệnh bắt giữ'],
    ['ma tuy', 'Hù dọa liên quan vụ án ma túy'],
    ['khai bao tai san', 'Ép khai báo tài sản'],
    ['otp', 'Yêu cầu đọc mã OTP'],
    ['ma xac thuc', 'Yêu cầu đọc mã xác thực'],
    ['chuyen tien', 'Thúc giục chuyển tiền'],
    ['chuyen gap', 'Thúc giục chuyển tiền gấp'],
    ['tai khoan an toan', 'Dụ chuyển tiền sang "tài khoản an toàn"'],
    ['cai ung dung', 'Hướng dẫn cài ứng dụng lạ'],
    ['chia se man hinh', 'Yêu cầu chia sẻ màn hình'],
    ['sinh trac hoc', 'Lấy cớ cập nhật sinh trắc học'],
    ['vneid', 'Lấy cớ cập nhật VNeID'],
    ['cap cuu', 'Báo tin cấp cứu khẩn cấp'],
    ['tai nan', 'Báo tin tai nạn bất ngờ'],
    ['chan thuong', 'Báo tin chấn thương khẩn'],
    ['mo gap', 'Thúc giục đóng tiền mổ gấp'],
    ['vien phi', 'Yêu cầu chuyển tiền viện phí'],
    ['thay giao', 'Xưng danh thầy/cô giáo'],
    ['co giao', 'Xưng danh thầy/cô giáo'],
    ['bac si', 'Xưng danh bác sĩ'],
  ];

  const matched = criticalTriggers
    .filter(([kw]) => normalized.includes(kw))
    .map(([, label]) => label);

  if (
    matched.length >= 2 ||
    normalized.includes('otp') ||
    normalized.includes('tai khoan an toan') ||
    emergencyCheck.triggered ||
    policeCheck.triggered
  ) {
    return {
      level: 'red',
      matchedTriggers: matched,
      alertHeadline: 'CẢNH BÁO CUỘC GỌI NGUY HIỂM: Phát hiện kịch bản lừa đảo qua điện thoại!',
    };
  }
  if (matched.length === 1) {
    return {
      level: 'orange',
      matchedTriggers: matched,
      alertHeadline: 'LƯU Ý: Cuộc gọi nhắc tới nội dung nhạy cảm — chưa vội làm theo.',
    };
  }
  return {
    level: 'green',
    matchedTriggers: [],
    alertHeadline: 'Chưa ghi nhận từ khóa thúc ép hay đòi OTP trong đoạn thoại.',
  };
}

export function classifyChatAlertLevel(
  userMessage: string,
  replyText: string,
  scanContext = ''
): AlertLevel {
  if (
    !scanContext &&
    (isSelfProtectiveOtpOrAuthNotice(userMessage) || isLegitimateServiceNotice(userMessage).matched)
  ) {
    return 'green';
  }

  const callRisk = detectLiveCallRisk(userMessage);
  if (callRisk.level === 'red') return 'red';

  const ruleEval = evaluateRuleBasedMessage(userMessage, '', []);
  if (ruleEval.alertLevel === 'red') return 'red';

  const normMsg = stripDiacritics(userMessage);
  const normReply = stripDiacritics(replyText);

  if (
    normReply.includes('canh bao cuoc goi nguy hiem') ||
    normReply.includes('canh bao do') ||
    normReply.includes('cup may ngay') ||
    normMsg.includes('.apk')
  ) {
    return 'red';
  }

  if (scanContext.toUpperCase().includes('MỨC CẢNH BÁO: RED')) {
    return 'red';
  }

  if (
    callRisk.level === 'orange' ||
    ruleEval.alertLevel === 'orange' ||
    (normMsg.includes('link') && (normMsg.includes('la') || normMsg.includes('bam'))) ||
    normMsg.includes('bien lai') ||
    normMsg.includes('cat ghep') ||
    normMsg.includes('chuyen khoan') ||
    normReply.includes('luu y') ||
    normReply.includes('canh giac') ||
    scanContext.toUpperCase().includes('MỨC CẢNH BÁO: ORANGE')
  ) {
    return 'orange';
  }

  return 'green';
}

export function isShortenedOrApkUrl(rawUrl: string): { isShortened: boolean; isApkOrBinary: boolean } {
  const parsed = normalizeLookupUrl(rawUrl);
  if (!parsed.valid) return { isShortened: false, isApkOrBinary: false };
  const isShortened = URL_SHORTENER_HOSTS.some(
    (h) => parsed.hostname === h || parsed.hostname.endsWith(`.${h}`)
  );
  const lowerUrl = parsed.normalized.toLowerCase();
  const isApkOrBinary = /\.(apk|exe|msi|bat|scr|ipa)(?:$|\?)/i.test(lowerUrl);
  return { isShortened, isApkOrBinary };
}

export function inspectUrlHeuristics(rawUrl: string): {
  valid: boolean;
  normalizedUrl: string;
  hostname: string;
  status: 'safe_signal' | 'suspicious' | 'danger' | 'unverified';
  reasons: string[];
} {
  const parsed = normalizeLookupUrl(rawUrl);
  if (!parsed.valid) {
    return {
      valid: false,
      normalizedUrl: '',
      hostname: '',
      status: 'unverified',
      reasons: ['Đường link không đúng định dạng URL hợp lệ.'],
    };
  }

  const host = parsed.hostname;
  const reasons: string[] = [];
  let riskPoints = 0;

  const { isShortened, isApkOrBinary } = isShortenedOrApkUrl(parsed.normalized);
  if (isApkOrBinary) {
    riskPoints += 4;
    reasons.push('Liên kết trỏ trực tiếp tới tệp cài đặt (.apk/.exe) — nguy cơ chiếm quyền điều khiển điện thoại.');
  }
  if (isShortened) {
    riskPoints += 1;
    reasons.push('Liên kết dùng dịch vụ rút gọn URL che giấu địa chỉ đích thật sự.');
  }
  if (/^\d{1,3}(?:\.\d{1,3}){3}$/.test(host)) {
    riskPoints += 3;
    reasons.push('Link dùng địa chỉ IP trực tiếp thay vì tên miền chính thức.');
  }
  if (host.includes('xn--')) {
    riskPoints += 3;
    reasons.push('Tên miền chứa ký tự mã hóa quốc tế (Punycode) dễ dùng để giả mạo chữ cái.');
  }
  const suspiciousTlds = [
    '.xyz',
    '.top',
    '.click',
    '.vip',
    '.loan',
    '.club',
    '.shop',
    '.icu',
    '.cc',
    '.tk',
    '.link',
    '.site',
    '.online',
    '.live',
    '.buzz',
    '.work',
    '.win',
    '.bet',
    '.fun',
    '.cfd',
    '.sbs',
    '.store',
    '.space',
    '.cloud',
  ];
  const hasSuspiciousTld = suspiciousTlds.some((tld) => host.endsWith(tld));
  if (hasSuspiciousTld) {
    riskPoints += 2;
    reasons.push('Đuôi tên miền thường bị lợi dụng cho trang giả mạo, cài app độc hại hoặc khuyến mãi ảo.');
  }
  if ((host.match(/-/g) ?? []).length >= 2) {
    riskPoints += 1;
    reasons.push('Tên miền có nhiều dấu gạch ngang ghép từ dễ gây nhầm lẫn.');
  }

  const hostLabels = host.split('.').filter(Boolean);
  const hasNonWwwSubdomain =
    hostLabels.length >= 3 &&
    hostLabels[0] !== 'www' &&
    !host.endsWith('.com.vn') &&
    !host.endsWith('.net.vn') &&
    !host.endsWith('.org.vn') &&
    !host.endsWith('.edu.vn') &&
    !host.endsWith('.gov.vn');
  const promoOrAppBaitTokens = ['365', 'best', 'bet', 'vip', 'win', '88', '68', 'tang', 'uudai', 'nhanqua', 'gift', 'bonus', 'taiapp', 'apk'];
  const hasBaitPattern =
    /\d/.test(host) || promoOrAppBaitTokens.some((tok) => host.replace(/[-.]/g, '').includes(tok));

  if (hasSuspiciousTld && (hasNonWwwSubdomain || hasBaitPattern)) {
    riskPoints += 1;
    reasons.push('Tên miền phụ hoặc cấu trúc gắn số/từ khóa dụ tải app lạ trên đuôi tên miền rủi ro cao.');
  }

  if (host === 'zalo.me' || host === 't.me' || host.endsWith('.t.me')) {
    riskPoints += 1;
    reasons.push(
      'Đường link dẫn vào nhóm chat Zalo/Telegram ngoài luồng — kẻ gian thường dùng để dụ làm nhiệm vụ hoặc lôi kéo đầu tư.'
    );
  }

  const isOfficialBankOrGov = OFFICIAL_BANK_DOMAINS.some(
    (domain) => host === domain || host.endsWith(`.${domain}`)
  );
  const isOfficialCarrier = OFFICIAL_CARRIER_DOMAINS.some(
    (domain) => host === domain || host.endsWith(`.${domain}`)
  );

  if ((isOfficialBankOrGov || isOfficialCarrier) && !isApkOrBinary) {
    return {
      valid: true,
      normalizedUrl: parsed.normalized,
      hostname: host,
      status: 'safe_signal',
      reasons: ['Tên miền khớp với hệ thống ngân hàng, nhà mạng hoặc cổng dịch vụ công chính thức tại Việt Nam.'],
    };
  }

  const lookalikeKeywords = [
    'vietcombank',
    'vcb-digibank',
    'vcbdigibank',
    'techcombank',
    'bidv',
    'agribank',
    'mb-bank',
    'mbbank',
    'vneid',
    'dichvucong',
    'bocongan',
    'evn',
    'zalopay',
    'momo',
    'shoopee',
  ];
  const hostCompact = host.replace(/[-.]/g, '');
  if (lookalikeKeywords.some((kw) => hostCompact.includes(kw.replace(/-/g, '')))) {
    riskPoints += 3;
    reasons.push('Tên miền chứa tên ngân hàng/cơ quan nhà nước nhưng KHÔNG phải tên miền chính thức.');
  }

  if (riskPoints >= 3) {
    return { valid: true, normalizedUrl: parsed.normalized, hostname: host, status: 'danger', reasons };
  }
  if (riskPoints >= 1) {
    return { valid: true, normalizedUrl: parsed.normalized, hostname: host, status: 'suspicious', reasons };
  }
  return {
    valid: true,
    normalizedUrl: parsed.normalized,
    hostname: host,
    status: 'unverified',
    reasons: ['Chưa có dấu hiệu giả mạo rõ rệt về cấu trúc tên miền, nhưng Ông/Bà vẫn nên tự mở ứng dụng chính thức để kiểm tra.'],
  };
}

export function isSelfProtectiveOtpOrAuthNotice(text: string): boolean {
  const normalized = stripDiacritics(text);
  const entities = extractEntitiesFromText(text, '');
  if (entities.urls.length > 0 || entities.phones.length > 0) return false;
  if (/\b(?:stk|so tai khoan|chuyen vao|gui ve stk|vao tai khoan)\b/.test(normalized)) return false;

  const dangerousCues = [
    'trung thuong',
    'da trung',
    'nhan thuong',
    'khoa tai khoan',
    'khoa 2 chieu',
    'bi tru',
    'huy giao dich',
    'lenh bat',
    'trieu tap',
    'ma tuy',
    'phi giai ngan',
    'phi hai quan',
    'phi lam ho so',
    'tuyen ctv',
    'chot don',
    'loi nhuan',
    'keo von',
    'tai app',
    'tai ngay app',
    'cai ung dung',
    'vneid',
    'cap cuu',
    'mo gap',
  ];
  if (dangerousCues.some((kw) => normalized.includes(kw))) return false;

  const hasOtpOrAuthCode =
    /(?:ma otp|ma xac nhan|ma xac thuc)[^.\n]{0,60}\b\d{4,8}\b/.test(normalized);
  const hasAntiShareWarning =
    normalized.includes('khong chia se') ||
    normalized.includes('khong cung cap') ||
    normalized.includes('tuyet doi khong');
  return hasOtpOrAuthCode && hasAntiShareWarning;
}

export function isLegitimateServiceNotice(text: string): {
  matched: boolean;
  scamType: string;
  summary: string;
  actionSteps: string[];
} {
  const normalized = stripDiacritics(text);
  const entities = extractEntitiesFromText(text, '');
  if (entities.urls.length > 0 || entities.phones.length > 0) {
    return { matched: false, scamType: '', summary: '', actionSteps: [] };
  }

  const blockedCues = [
    'otp',
    'mat khau',
    'ma xac thuc',
    'stk',
    'so tai khoan',
    'chuyen vao',
    'gui phi',
    'dong phi',
    'nap them',
    'phi giai ngan',
    'phi hai quan',
    'phi lam ho so',
    'khoa 2 chieu',
    'khoa tai khoan',
    'bi tru',
    'huy giao dich',
    'trung thuong',
    'da trung',
    'lenh bat',
    'trieu tap',
    'ra toa',
    'ma tuy',
    'khai bao tai san',
    'tai app',
    'cai ung dung',
    'vneid',
    'tuyen ctv',
    'chot don',
    'keo von',
    'cam ket loi nhuan',
    'cap cuu',
    'mo gap',
  ];
  if (blockedCues.some((kw) => normalized.includes(kw))) {
    return { matched: false, scamType: '', summary: '', actionSteps: [] };
  }

  if (
    /(?:so du tk|bien dong so du|so du tai khoan|\btk\s+\d)/.test(normalized) &&
    /[+-]\s*\d[\d.,]*\s*(?:vnd|d\b)/.test(normalized)
  ) {
    return {
      matched: true,
      scamType: 'Thông báo biến động số dư tài khoản',
      summary:
        'Đây là tin nhắn báo biến động số dư thông thường, không có đường link lạ hay yêu cầu chuyển tiền, đọc OTP.',
      actionSteps: [
        'Mở trực tiếp ứng dụng ngân hàng của Ông/Bà để đối chiếu số dư thực tế nếu cần.',
        'Không chuyển trả lại nếu có người lạ bất ngờ nhắn đòi tiền "chuyển nhầm".',
      ],
    };
  }

  if (
    (normalized.includes('evn') ||
      normalized.includes('tien dien') ||
      normalized.includes('tiendien') ||
      normalized.includes('tien nuoc')) &&
    (normalized.includes('ung dung ngan hang') ||
      normalized.includes('vi dien tu') ||
      normalized.includes('ma kh'))
  ) {
    return {
      matched: true,
      scamType: 'Thông báo cước Điện lực / Dịch vụ công ích',
      summary:
        'Thông báo nhắc thanh toán cước qua ứng dụng Ngân hàng hoặc Ví điện tử chính thức, không kèm link lạ, số cá nhân hay lời dọa cắt điện tức thì.',
      actionSteps: [
        'Tự mở ứng dụng ngân hàng hoặc ví điện tử quen dùng để kiểm tra mã khách hàng và thanh toán.',
        'Tuyệt đối không gọi lại số lạ hoặc cung cấp mã OTP nếu có người gọi đòi đóng gấp.',
      ],
    };
  }

  if (
    (normalized.includes('nhac lich kham') ||
      normalized.includes('lich kham') ||
      normalized.includes('lich tai kham')) &&
    (normalized.includes('benh vien') ||
      normalized.includes('bv ') ||
      normalized.includes('chuyen khoa') ||
      normalized.includes('phong kham'))
  ) {
    return {
      matched: true,
      scamType: 'Thông báo nhắc lịch khám bệnh',
      summary:
        'Tin nhắn nhắc lịch khám trực tiếp tại bệnh viện (mang theo BHYT/CCCD khi đi khám), không yêu cầu chuyển tiền hay bấm đường link.',
      actionSteps: [
        'Kiểm tra lại giấy hẹn hoặc liên hệ tổng đài bệnh viện nếu cần đổi lịch.',
        'Chỉ xuất trình CCCD/BHYT trực tiếp tại quầy tiếp đón của bệnh viện.',
      ],
    };
  }

  if (
    (normalized.includes('viettel') ||
      normalized.includes('vinaphone') ||
      normalized.includes('mobifone')) &&
    (normalized.includes('dang ky thanh cong goi cuoc') ||
      /\bsoan\s+[a-z0-9]+\s+gui\s+\d{3,4}\b/.test(normalized))
  ) {
    return {
      matched: true,
      scamType: 'Thông báo gói cước nhà mạng hợp lệ',
      summary:
        'Thông báo xác nhận gói cước kèm đầu số tra cứu chính thức của nhà mạng, không chứa đường link lạ hay đòi thông tin cá nhân.',
      actionSteps: [
        'Kiểm tra gói cước trực tiếp qua ứng dụng chính thức của nhà mạng (My Viettel / My VNPT / My MobiFone).',
      ],
    };
  }

  if (
    normalized.includes('kinh chuc') &&
    (normalized.includes('sinh nhat') ||
      normalized.includes('nam moi') ||
      normalized.includes('dong hanh'))
  ) {
    return {
      matched: true,
      scamType: 'Tin nhắn chúc mừng / tri ân khách hàng',
      summary:
        'Tin nhắn chúc mừng sinh nhật hoặc tri ân thông thường, không có đường link, số tài khoản hay yêu cầu thao tác gì.',
      actionSteps: ['Tin nhắn an toàn, Ông/Bà không cần thao tác hoặc phản hồi gì thêm.'],
    };
  }

  return { matched: false, scamType: '', summary: '', actionSteps: [] };
}

export function detectPoliceOrLegalThreatScam(text: string): { triggered: boolean; evidence: string } {
  const normalized = stripDiacritics(text);
  const authorityCues = [
    'cuc csdt',
    'csdt',
    'cong an',
    'canh sat',
    'vien kiem sat',
    'toa an',
    'bo cong an',
    'can bo ',
  ];
  const threatOrTrapCues = [
    'ma tuy',
    'rua tien',
    'xuyen quoc gia',
    'du an ma tuy',
    'khai bao tai san',
    'co mat tai',
    'cttt',
    'trieu tap',
    'giay trieu tap',
    'lenh bat',
    'ra toa',
    'tai khoan an toan',
    'chung minh vo toi',
    'qua zalo',
    'lien quan den du an',
    'lien quan den vu an',
  ];
  const authMatches = authorityCues.filter((kw) => normalized.includes(kw));
  const trapMatches = threatOrTrapCues.filter((kw) => normalized.includes(kw));

  if ((authMatches.length >= 1 && trapMatches.length >= 1) || trapMatches.length >= 2) {
    return {
      triggered: true,
      evidence:
        'Mạo danh cơ quan Công an/CSĐT/Tòa án hù dọa liên quan án ma túy, lừa đảo hoặc yêu cầu liên hệ qua Zalo để khai báo tài sản.',
    };
  }
  return { triggered: false, evidence: '' };
}

export function detectTaskRecruitmentScam(text: string): { triggered: boolean; evidence: string } {
  const normalized = stripDiacritics(text);
  const roleLures = [
    'tuyen ctv',
    'cong tac vien',
    'lam viec tai nha',
    'viec nhe luong cao',
    'chot don',
    'lam nhiem vu',
    'tang tuong tac',
  ];
  const financialOrContactTraps = [
    'thanh toan qua stk',
    'qua stk',
    'ung tien',
    'luong theo ngay',
    'nhan luong theo ngay',
    'chiet khau',
    'hoa hong',
    'zalo.me/',
    't.me/',
    'shoopee',
  ];
  const hasDailyWageRange = /\b\d+\s*k\s*[-–]\s*\d+\s*k\b/.test(normalized);
  const hasRole = roleLures.some((kw) => normalized.includes(kw));
  const hasTrap =
    financialOrContactTraps.some((kw) => normalized.includes(kw)) || hasDailyWageRange;

  if ((hasRole && hasTrap) || (normalized.includes('chot don') && normalized.includes('stk'))) {
    return {
      triggered: true,
      evidence:
        'Dụ tuyển cộng tác viên làm việc tại nhà, chốt đơn thanh toán qua STK hoặc mời vào nhóm Zalo/Telegram nhận lương theo ngày — thủ đoạn lừa đảo nạp tiền làm nhiệm vụ.',
    };
  }
  return { triggered: false, evidence: '' };
}

export function detectAdvanceFeeScam(text: string): { triggered: boolean; evidence: string } {
  const normalized = stripDiacritics(text);
  const prizeOrParcelLures = [
    'trung thuong',
    'da trung',
    'trung giai',
    'xe may sh',
    'tri an khach hang',
    'kien hang',
    'thung hang',
    'cua khau',
    'tien mat',
    'usd',
  ];
  const feeDemands = [
    'phi lam ho so',
    'phi nhan thuong',
    'phi hai quan',
    'phi giai ngan',
    'phi mo khoa',
    'dong phi',
    'gui phi',
    'giai toa hang',
    've stk',
    'vao stk',
  ];
  const hasLure = prizeOrParcelLures.some((kw) => normalized.includes(kw));
  const hasFee = feeDemands.some((kw) => normalized.includes(kw));

  if (
    (hasLure && hasFee) ||
    ((normalized.includes('phi hai quan') || normalized.includes('phi lam ho so')) &&
      normalized.includes('stk'))
  ) {
    return {
      triggered: true,
      evidence:
        'Thông báo trúng thưởng hoặc gửi kiện hàng/tiền mặt từ nước ngoài rồi đòi đóng phí làm hồ sơ / phí hải quan vào STK — bẫy lừa chiếm đoạt tiền cọc.',
    };
  }
  return { triggered: false, evidence: '' };
}

export function detectInvestmentScam(text: string): { triggered: boolean; evidence: string } {
  const normalized = stripDiacritics(text);
  const investmentSignals = [
    'keo von',
    'chung khoan quoc te',
    'san chung khoan',
    'san quoc te',
    'cam ket loi nhuan',
    'bao loi',
    'bao lo',
    'chuyen gia ai',
    'chuyen gia tai chinh',
    'nhap von',
    'rut ve',
  ];
  const matchedSignals = investmentSignals.filter((kw) => normalized.includes(kw));
  const hasHighDailyReturn = /\b\d+\s*%\s*\/\s*(?:ngay|tuan)\b/.test(normalized);
  const hasTelegramOrZalo = normalized.includes('t.me/') || normalized.includes('zalo.me/');

  if (
    matchedSignals.length >= 2 ||
    (matchedSignals.length >= 1 && (hasHighDailyReturn || hasTelegramOrZalo))
  ) {
    return {
      triggered: true,
      evidence:
        'Hứa hẹn chuyên gia kéo vốn chứng khoán quốc tế, cam kết lợi nhuận cao bất thường và dẫn vào nhóm Telegram/Zalo — chiêu trò lừa đảo đầu tư tài chính.',
    };
  }
  return { triggered: false, evidence: '' };
}

export function detectFakeBankDebitScam(text: string): { triggered: boolean; evidence: string } {
  const normalized = stripDiacritics(text);
  const entities = extractEntitiesFromText(text, '');
  const hasNonOfficialUrl = entities.urls.some((u) => {
    const check = inspectUrlHeuristics(u);
    return check.valid && check.status !== 'safe_signal';
  });
  if (
    normalized.includes('bi tru') &&
    (normalized.includes('huy giao dich') ||
      normalized.includes('giao dich tai nuoc ngoai') ||
      normalized.includes('hoan tien')) &&
    hasNonOfficialUrl
  ) {
    return {
      triggered: true,
      evidence:
        'Giả danh ngân hàng báo tài khoản vừa bị trừ tiền và dẫn đường link lạ để "hủy giao dịch" nhằm đánh cắp mật khẩu và mã OTP.',
    };
  }
  return { triggered: false, evidence: '' };
}

export function detectAppRewardScam(text: string): { triggered: boolean; evidence: string } {
  if (isOfficialCarrierPromotion(text)) {
    return { triggered: false, evidence: '' };
  }
  const normalized = stripDiacritics(text);
  const appLures = [
    'tai ngay app',
    'tai app',
    'tai ung dung',
    'cai app',
    'cai ngay app',
    'cai dat app',
    'cai dat ung dung',
  ];
  const rewardLures = [
    'tang ngay',
    'nhan ngay',
    'nhan tien',
    'tang tien',
    'uu dai',
    'qua tang',
    'li xi',
    'hoa hong',
    'lam nhiem vu',
    'cong tac vien',
    'viec nhe luong cao',
  ];
  const hasAppLure = appLures.some((kw) => normalized.includes(kw));
  const hasRewardLure =
    rewardLures.some((kw) => normalized.includes(kw)) ||
    /\b\d+\s*(?:k|nghin|ngan|trieu|tr|vnd)\b/.test(normalized);
  const hasLinkCue =
    normalized.includes('truy cap') ||
    normalized.includes('bam vao') ||
    normalized.includes('nhan vao') ||
    /https?:\/\//i.test(text);

  if (hasAppLure && (hasRewardLure || hasLinkCue)) {
    return {
      triggered: true,
      evidence:
        'Dụ tải ứng dụng ngoài luồng kèm lời hứa tặng tiền/ưu đãi và đường link lạ — chiêu trò lừa đảo cài mã độc đánh cắp tiền hoặc dụ làm nhiệm vụ.',
    };
  }
  return { triggered: false, evidence: '' };
}

export function evaluateRuleBasedMessage(
  text: string,
  qrPayload = '',
  contacts: TrustedContact[] = []
): Omit<ScanResult, 'id' | 'sourceMode' | 'createdAt' | 'imagePreviewUrl'> {
  const combined = `${text}\n${qrPayload}`.trim();
  const normalized = stripDiacritics(combined);
  const entities = extractEntitiesFromText(combined, qrPayload);
  const receiptForensics = analyzeReceiptConsistency(combined);

  let level: AlertLevel = 'green';
  let scamType = 'Nội dung chưa thấy dấu hiệu lừa đảo';
  let summary = 'Nội dung trông hợp lý và chưa ghi nhận dấu hiệu thúc ép hoặc đòi thông tin nhạy cảm.';
  const evidence: ScanResult['visualEvidence'] = [];
  const actionSteps: string[] = [];

  const safeOtpNotice = !qrPayload && isSelfProtectiveOtpOrAuthNotice(combined);
  const safeServiceNotice = !qrPayload
    ? isLegitimateServiceNotice(combined)
    : { matched: false, scamType: '', summary: '', actionSteps: [] as string[] };

  if (isOfficialCarrierPromotion(combined)) {
    level = 'green';
    scamType = 'Thông báo khuyến mãi nhà mạng hợp lệ';
    summary =
      'Thông báo khớp tên miền chính thức của VNPT/VinaPhone và không yêu cầu mã OTP, mật khẩu hay chuyển khoản cá nhân.';
    actionSteps.push(
      'Kiểm tra chi tiết trong ứng dụng My VNPT chính thức.',
      'Không cung cấp mã OTP hoặc mật khẩu cho bất kỳ ai.'
    );
  } else if (safeOtpNotice) {
    level = 'green';
    scamType = 'Thông báo mã xác thực OTP / mật khẩu hợp lệ';
    summary =
      'Tin nhắn gửi mã xác thực kèm lời nhắc tuyệt đối không chia sẻ cho người khác, không chứa đường link lạ hay số điện thoại gọi lại.';
    actionSteps.push(
      'Nếu chính Ông/Bà vừa thao tác giao dịch hoặc đổi mật khẩu thì có thể sử dụng mã này.',
      'Nếu Ông/Bà KHÔNG hề yêu cầu giao dịch, tuyệt đối giữ kín mã và không đọc cho bất kỳ ai.'
    );
  } else if (safeServiceNotice.matched) {
    level = 'green';
    scamType = safeServiceNotice.scamType;
    summary = safeServiceNotice.summary;
    actionSteps.push(...safeServiceNotice.actionSteps);
  } else {
    const redPatterns = [
      'otp',
      'ma xac thuc',
      'nap them',
      'phi giai ngan',
      'phi mo khoa',
      'phi hai quan',
      'phi lam ho so',
      'khoa tai khoan',
      'khoa sau',
      'khoa 2 chieu',
      'khoa hai chieu',
      'chuan hoa tti',
      'chuan hoa tttb',
      'tranh bi thu hoi',
      'thu hoi sim',
      'trung thuong',
      'nhan thuong',
      'vneid',
      'sinh trac hoc',
      'lenh bat',
      'ra toa',
      'giay trieu tap',
      'trieu tap',
      'nop phat',
      'bao lanh',
      'giu bi mat',
      'chuyen tam',
      'tai khoan an toan',
      'cai ung dung',
      'tai ngay app',
      'tai app',
    ];
    const matchedRed = redPatterns.filter((p) => normalized.includes(p));
    const urlStatuses = entities.urls.map((u) => inspectUrlHeuristics(u));
    const hasDangerUrl = urlStatuses.some((u) => u.status === 'danger');
    const hasSuspiciousUrl = urlStatuses.some((u) => u.status === 'suspicious');
    const hasUnverifiedUrlWithUnsolicitedCue =
      urlStatuses.some((u) => u.status === 'unverified') &&
      (entities.phones.length > 0 ||
        ['truy cap', 'uu dai', 'tang ngay', 'nhan ngay', 'qua tang', 'bam vao', 'nhan vao'].some((kw) =>
          normalized.includes(kw)
        ));
    const emergencyScam = detectEmergencyTransferScam(combined);
    const appRewardScam = detectAppRewardScam(combined);
    const policeScam = detectPoliceOrLegalThreatScam(combined);
    const taskScam = detectTaskRecruitmentScam(combined);
    const advanceFeeScam = detectAdvanceFeeScam(combined);
    const investmentScam = detectInvestmentScam(combined);
    const fakeDebitScam = detectFakeBankDebitScam(combined);

    if (
      matchedRed.length >= 2 ||
      hasDangerUrl ||
      receiptForensics.anomalies.length > 0 ||
      emergencyScam.triggered ||
      appRewardScam.triggered ||
      policeScam.triggered ||
      taskScam.triggered ||
      advanceFeeScam.triggered ||
      investmentScam.triggered ||
      fakeDebitScam.triggered
    ) {
      level = 'red';
      scamType =
        receiptForensics.anomalies.length > 0
          ? 'Biên lai chuyển khoản / giải ngân giả mạo'
          : emergencyScam.triggered
            ? emergencyScam.isTeacherOrMedical
              ? 'Giả danh thầy cô/bác sĩ báo cấp cứu lừa chuyển tiền'
              : 'Báo tai nạn/cấp cứu khẩn cấp thúc ép chuyển tiền'
            : policeScam.triggered
              ? 'Giả danh Công an / Cơ quan điều tra đe dọa pháp lý'
              : taskScam.triggered
                ? 'Lừa đảo tuyển CTV / chốt đơn thanh toán qua STK'
                : advanceFeeScam.triggered
                  ? 'Lừa đảo trúng thưởng / quà nước ngoài đóng phí'
                  : investmentScam.triggered
                    ? 'Lừa đảo đầu tư tài chính / kéo vốn lợi nhuận cao'
                    : fakeDebitScam.triggered
                      ? 'Giả danh ngân hàng báo trừ tiền + link giả'
                      : hasDangerUrl
                        ? 'Giả mạo đường link / QR ngân hàng & cơ quan'
                        : appRewardScam.triggered
                          ? 'Lừa đảo dụ tải ứng dụng lạ / tặng tiền ảo'
                          : 'Kịch bản lừa đảo chiếm đoạt tài sản';
      summary = emergencyScam.triggered
        ? 'Phát hiện kịch bản lừa đảo khẩn cấp: báo tin tai nạn/cấp cứu và thúc ép chuyển tiền gấp vào tài khoản cá nhân.'
        : policeScam.triggered
          ? policeScam.evidence
          : taskScam.triggered
            ? taskScam.evidence
            : advanceFeeScam.triggered
              ? advanceFeeScam.evidence
              : investmentScam.triggered
                ? investmentScam.evidence
                : fakeDebitScam.triggered
                  ? fakeDebitScam.evidence
                  : appRewardScam.triggered
                    ? 'Phát hiện chiêu trò dụ tải app lạ để nhận tiền thưởng/ưu đãi — tuyệt đối không bấm link hay cài ứng dụng ngoài luồng.'
                    : 'Phát hiện dấu hiệu lừa đảo rõ ràng như thúc ép khẩn cấp, yêu cầu OTP/phí giải ngân hoặc đường link giả mạo.';
      if (emergencyScam.triggered) {
        evidence.push({
          category: 'Kịch bản báo cấp cứu giả mạo',
          finding: emergencyScam.evidence,
          severity: 'high',
        });
      }
      if (policeScam.triggered) {
        evidence.push({
          category: 'Mạo danh cơ quan Công an / CSĐT',
          finding: policeScam.evidence,
          severity: 'high',
        });
      }
      if (taskScam.triggered) {
        evidence.push({
          category: 'Dụ tuyển CTV / chốt đơn',
          finding: taskScam.evidence,
          severity: 'high',
        });
      }
      if (advanceFeeScam.triggered) {
        evidence.push({
          category: 'Bẫy đóng phí nhận thưởng / nhận quà',
          finding: advanceFeeScam.evidence,
          severity: 'high',
        });
      }
      if (investmentScam.triggered) {
        evidence.push({
          category: 'Dụ đầu tư / kéo vốn cam kết lời',
          finding: investmentScam.evidence,
          severity: 'high',
        });
      }
      if (fakeDebitScam.triggered) {
        evidence.push({
          category: 'Giả mạo cảnh báo trừ tiền ngân hàng',
          finding: fakeDebitScam.evidence,
          severity: 'high',
        });
      }
      if (appRewardScam.triggered) {
        evidence.push({
          category: 'Dụ tải ứng dụng & tặng tiền ảo',
          finding: appRewardScam.evidence,
          severity: 'high',
        });
      }
      if (matchedRed.length > 0) {
        evidence.push({
          category: 'Ngôn từ thúc ép / nhạy cảm',
          finding: `Xuất hiện cụm từ rủi ro cao (${matchedRed.slice(0, 3).join(', ')}).`,
          severity: 'high',
        });
      }
      if (hasDangerUrl) {
        const bad = urlStatuses.find((u) => u.status === 'danger');
        evidence.push({
          category: 'Liên kết / QR nguy hiểm',
          finding: `${bad?.hostname}: ${bad?.reasons[0]}`,
          severity: 'high',
        });
      }
      for (const anomaly of receiptForensics.anomalies) {
        evidence.push({
          category: 'Phân tích biên lai',
          finding: anomaly,
          severity: 'high',
        });
      }
      if (emergencyScam.triggered) {
        actionSteps.push(
          'DỪNG NGAY: Tuyệt đối không chuyển tiền vào số tài khoản lạ dù tin nhắn báo cấp cứu hoặc mổ gấp.',
          'Gọi trực tiếp ngay vào số điện thoại cũ của bố mẹ cháu, giáo viên chủ nhiệm hoặc tổng đài bệnh viện để kiểm chứng.',
          'Không tin lời thúc ép chuyển khoản gấp; hỏi ngay Câu hỏi bí mật gia đình hoặc gọi số SOS người thân.'
        );
      } else {
        actionSteps.push(
          'Tuyệt đối không chuyển tiền, không đọc mã OTP và không cài tệp/ứng dụng lạ.',
          'Không bấm vào liên kết hoặc quét mã QR trong nội dung này.',
          'Tự gọi lại số ngân hàng sau thẻ ATM hoặc người thân theo số cũ đã lưu.'
        );
      }
    } else if (
      matchedRed.length === 1 ||
      hasSuspiciousUrl ||
      hasUnverifiedUrlWithUnsolicitedCue ||
      detectFamilyImpersonationTrigger(combined)
    ) {
      level = 'orange';
      scamType = detectFamilyImpersonationTrigger(combined)
        ? 'Nghi vấn mạo danh người thân vay/xin tiền gấp'
        : 'Nội dung đáng ngờ cần xác minh thêm';
      summary = 'Có yếu tố bất thường hoặc chưa xác minh được nguồn gửi, Ông/Bà chưa nên làm theo ngay.';
      evidence.push({
        category: 'Tín hiệu đáng nghi',
        finding: 'Nội dung yêu cầu hành động khẩn hoặc chứa liên kết chưa rõ uy tín.',
        severity: 'medium',
      });
      actionSteps.push(
        'Dừng lại kiểm chứng trực tiếp bằng cách gọi vào số điện thoại cũ đã lưu.',
        'Không bấm link hoặc chuyển tiền khi chưa gặp mặt/nghe giọng xác nhận.'
      );
    } else {
      actionSteps.push(
        'Giữ thói quen kiểm tra lại thông tin trên ứng dụng chính thức.',
        'Không chia sẻ OTP hay mật khẩu ngân hàng cho bất kỳ ai.'
      );
    }
  }

  return mergeImageScanSignals(
    {
      alertLevel: level,
      scamType,
      confidence: level === 'green' ? 'medium' : 'high',
      summary,
      visualEvidence: evidence,
      extractedText: text,
      extractedEntities: entities,
      actionSteps,
      receiptForensics,
      familyChallengeTriggered: detectFamilyImpersonationTrigger(combined),
      reply: summary,
    },
    qrPayload,
    contacts
  );
}

export function mergeImageScanSignals(
  aiScan: Omit<ScanResult, 'id' | 'sourceMode' | 'createdAt' | 'imagePreviewUrl'>,
  qrPayload: string,
  contacts: TrustedContact[],
  qrBbox?: BoundingBox
): Omit<ScanResult, 'id' | 'sourceMode' | 'createdAt' | 'imagePreviewUrl'> {
  const combinedText = `${aiScan.extractedText}\n${qrPayload}`.trim();
  const entities = extractEntitiesFromText(combinedText, qrPayload);
  const mergedUrls = Array.from(new Set([...(aiScan.extractedEntities?.urls ?? []), ...entities.urls]));
  const mergedPhones = Array.from(new Set([...(aiScan.extractedEntities?.phones ?? []), ...entities.phones]));
  const mergedAccounts = Array.from(
    new Set([...(aiScan.extractedEntities?.bankAccounts ?? []), ...entities.bankAccounts])
  );

  let level: AlertLevel = aiScan.alertLevel;
  let scamType = aiScan.scamType;
  let summary = aiScan.summary;
  const isGenericGreenCopy =
    scamType === 'Nội dung chưa thấy dấu hiệu lừa đảo' ||
    summary.startsWith('Nội dung trông hợp lý');
  const evidence = [...(aiScan.visualEvidence ?? [])];
  const actionSteps = [...(aiScan.actionSteps ?? [])];
  let impersonationWarning = '';

  const receiptForensics = aiScan.receiptForensics ?? analyzeReceiptConsistency(combinedText);
  if (receiptForensics.anomalies.length > 0 && level === 'green') {
    level = 'orange';
    if (isGenericGreenCopy) {
      scamType = 'Biên lai chuyển khoản có dấu hiệu bất thường';
      summary = receiptForensics.anomalies[0];
    }
  }

  // Check QR URL safety or VietQR bank transfer info if QR decoded
  let parsedVietQr: VietQrInfo | null = aiScan.vietQr ?? null;
  if (qrPayload) {
    parsedVietQr = parseVietQrPayload(qrPayload);
    if (parsedVietQr) {
      const qrRisk = evaluateVietQrRisk(parsedVietQr, contacts, combinedText);
      if (qrRisk.alertLevel === 'red') {
        level = 'red';
        if (isGenericGreenCopy || scamType === 'Nội dung chưa thấy dấu hiệu lừa đảo') {
          scamType = 'Lừa đảo thu tiền qua mã VietQR';
          summary = qrRisk.warnings[0] || summary;
        }
      } else if (qrRisk.alertLevel === 'orange' && level === 'green') {
        level = 'orange';
        if (isGenericGreenCopy) {
          scamType = 'Mã VietQR chuyển tiền cần xác minh';
          summary = qrRisk.warnings[0] || summary;
        }
      }
      if (parsedVietQr.accountNumber && !mergedAccounts.includes(parsedVietQr.accountNumber)) {
        mergedAccounts.push(parsedVietQr.accountNumber);
      }
      if (qrRisk.warnings.length > 0) {
        evidence.unshift({
          category: 'Giải mã VietQR ngân hàng',
          finding: qrRisk.warnings[0],
          severity: qrRisk.alertLevel === 'red' ? 'high' : 'medium',
          bbox: qrBbox,
        });
      } else {
        evidence.push({
          category: 'Giải mã VietQR ngân hàng',
          finding: `Mã QR chuyển tới ${parsedVietQr.bankShortName} (STK: ${parsedVietQr.accountNumber}) khớp danh bạ đáng tin.`,
          severity: 'low',
          bbox: qrBbox,
        });
      }
    }

    const urlCheck = inspectUrlHeuristics(qrPayload);
    if (urlCheck.valid && (urlCheck.status === 'danger' || urlCheck.status === 'suspicious')) {
      const qrFinding =
        urlCheck.status === 'danger'
          ? `Mã QR trỏ tới đường link có dấu hiệu giả mạo (${urlCheck.hostname}): ${urlCheck.reasons[0]}`
          : `Mã QR chứa link đáng nghi (${urlCheck.hostname}): ${urlCheck.reasons[0]}`;
      const qrSeverity = urlCheck.status === 'danger' ? 'high' : 'medium';

      if (urlCheck.status === 'danger') {
        level = 'red';
        if (scamType === 'Nội dung chưa thấy dấu hiệu lừa đảo') {
          scamType = 'Mã QR dẫn tới đường link nguy hiểm';
          summary = qrFinding;
        }
      } else if (level === 'green') {
        level = 'orange';
        if (scamType === 'Nội dung chưa thấy dấu hiệu lừa đảo') {
          scamType = 'Mã QR chứa đường link đáng ngờ';
          summary = qrFinding;
        }
      }

      const existingIdx = evidence.findIndex(
        (ev) => ev.category === 'Mã QR trong ảnh' || ev.finding === qrFinding
      );
      if (existingIdx >= 0) {
        if (qrBbox && !evidence[existingIdx].bbox) {
          evidence[existingIdx] = { ...evidence[existingIdx], bbox: qrBbox };
        }
      } else {
        evidence.unshift({
          category: 'Mã QR trong ảnh',
          finding: qrFinding,
          severity: qrSeverity,
          bbox: qrBbox,
        });
      }
    }
  }

  const officialPromo = isOfficialCarrierPromotion(combinedText);
  const safeOtpNotice = !qrPayload && isSelfProtectiveOtpOrAuthNotice(combinedText);
  const safeServiceNotice = !qrPayload && isLegitimateServiceNotice(combinedText).matched;

  if (officialPromo && level !== 'red') {
    level = 'green';
    summary =
      'Đây có vẻ là thông báo khuyến mãi từ tên miền chính thức của VNPT/VinaPhone và không hỏi OTP hay chuyển khoản cá nhân.';
  }

  const textUrlChecks = mergedUrls.map((u) => inspectUrlHeuristics(u));
  const dangerTextUrl = textUrlChecks.find((u) => u.valid && u.status === 'danger');
  const suspiciousTextUrl = textUrlChecks.find((u) => u.valid && u.status === 'suspicious');
  if (dangerTextUrl) {
    level = 'red';
    if (isGenericGreenCopy || aiScan.alertLevel !== 'red') {
      scamType = 'Giả mạo đường link / QR ngân hàng & cơ quan';
      if (isGenericGreenCopy || aiScan.alertLevel === 'green') {
        summary = `Phát hiện đường link có dấu hiệu giả mạo nguy hiểm (${dangerTextUrl.hostname}): ${dangerTextUrl.reasons[0]}`;
      }
    }
    const dangerFinding = `${dangerTextUrl.hostname}: ${dangerTextUrl.reasons[0]}`;
    if (!evidence.some((ev) => ev.finding.includes(dangerTextUrl.hostname))) {
      evidence.unshift({
        category: 'Liên kết / QR nguy hiểm',
        finding: dangerFinding,
        severity: 'high',
      });
    }
    if (actionSteps.length === 0) {
      actionSteps.push(
        'Tuyệt đối không bấm vào đường link trong tin nhắn và không nhập thông tin cá nhân, CCCD hay mã OTP.',
        'Tự mở ứng dụng chính thức hoặc gọi tổng đài chính thức của đơn vị để kiểm chứng.'
      );
    }
  } else if (suspiciousTextUrl && level === 'green' && !officialPromo) {
    level = 'orange';
    if (isGenericGreenCopy) {
      scamType = 'Đường link lạ đáng ngờ cần cảnh giác';
      summary = `Phát hiện liên kết đáng nghi (${suspiciousTextUrl.hostname}): ${suspiciousTextUrl.reasons[0]}`;
    }
    if (!evidence.some((ev) => ev.finding.includes(suspiciousTextUrl.hostname))) {
      evidence.unshift({
        category: 'Liên kết đáng nghi',
        finding: `${suspiciousTextUrl.hostname}: ${suspiciousTextUrl.reasons[0]}`,
        severity: 'medium',
      });
    }
    if (actionSteps.length === 0) {
      actionSteps.push(
        'Không bấm vào đường link lạ khi chưa xác minh rõ nguồn gửi.',
        'Kiểm tra lại qua ứng dụng chính thức hoặc hỏi người thân trước khi thao tác.'
      );
    }
  }

  const extraScamDetectors: {
    triggered: boolean;
    category: string;
    scamType: string;
    evidence: string;
  }[] = [
    {
      ...detectPoliceOrLegalThreatScam(combinedText),
      category: 'Mạo danh cơ quan Công an / CSĐT',
      scamType: 'Giả danh Công an / Cơ quan điều tra đe dọa pháp lý',
    },
    {
      ...detectTaskRecruitmentScam(combinedText),
      category: 'Dụ tuyển CTV / chốt đơn',
      scamType: 'Lừa đảo tuyển CTV / chốt đơn thanh toán qua STK',
    },
    {
      ...detectAdvanceFeeScam(combinedText),
      category: 'Bẫy đóng phí nhận thưởng / nhận quà',
      scamType: 'Lừa đảo trúng thưởng / quà nước ngoài đóng phí',
    },
    {
      ...detectInvestmentScam(combinedText),
      category: 'Dụ đầu tư / kéo vốn cam kết lời',
      scamType: 'Lừa đảo đầu tư tài chính / kéo vốn lợi nhuận cao',
    },
    {
      ...detectFakeBankDebitScam(combinedText),
      category: 'Giả mạo cảnh báo trừ tiền ngân hàng',
      scamType: 'Giả danh ngân hàng báo trừ tiền + link giả',
    },
    {
      ...detectAppRewardScam(combinedText),
      category: 'Dụ tải ứng dụng & tặng tiền ảo',
      scamType: 'Lừa đảo dụ tải ứng dụng lạ / tặng tiền ảo',
    },
  ];

  for (const det of extraScamDetectors) {
    if (!det.triggered) continue;
    level = 'red';
    if (isGenericGreenCopy || aiScan.alertLevel !== 'red') {
      scamType = det.scamType;
      if (isGenericGreenCopy || aiScan.alertLevel === 'green') {
        summary = det.evidence;
      }
    }
    if (!evidence.some((ev) => ev.category === det.category)) {
      evidence.unshift({
        category: det.category,
        finding: det.evidence,
        severity: 'high',
      });
    }
    if (actionSteps.length === 0) {
      actionSteps.push(
        'Tuyệt đối không chuyển tiền, không bấm link và không làm theo hướng dẫn trong tin nhắn.',
        'Chặn số lạ hoặc gọi thẳng số người thân / tổng đài chính thức để kiểm chứng.'
      );
    }
  }

  const emergencyScam = detectEmergencyTransferScam(combinedText);
  if (emergencyScam.triggered) {
    level = 'red';
    if (isGenericGreenCopy || aiScan.alertLevel !== 'red') {
      scamType = emergencyScam.isTeacherOrMedical
        ? 'Giả danh thầy cô/bác sĩ báo cấp cứu lừa chuyển tiền'
        : 'Báo tai nạn/cấp cứu khẩn cấp thúc ép chuyển tiền';
      if (isGenericGreenCopy) {
        summary =
          'Phát hiện kịch bản lừa đảo khẩn cấp: báo tin tai nạn/cấp cứu và thúc ép chuyển tiền gấp vào tài khoản cá nhân.';
      }
    }
    if (!evidence.some((ev) => ev.category === 'Kịch bản báo cấp cứu giả mạo')) {
      evidence.unshift({
        category: 'Kịch bản báo cấp cứu giả mạo',
        finding: emergencyScam.evidence,
        severity: 'high',
      });
    }
    if (actionSteps.length === 0) {
      actionSteps.push(
        'DỪNG NGAY: Tuyệt đối không chuyển tiền vào số tài khoản lạ dù tin nhắn báo cấp cứu hoặc mổ gấp.',
        'Gọi trực tiếp ngay vào số điện thoại cũ của bố mẹ cháu, giáo viên chủ nhiệm hoặc tổng đài bệnh viện để kiểm chứng.'
      );
    }
  }

  const impersonation = detectImpersonation(combinedText, contacts);
  const skipBenignImpersonationEscalation = officialPromo || safeOtpNotice || safeServiceNotice;
  if (impersonation.matchedBlocked.length > 0) {
    level = 'red';
    impersonationWarning = impersonation.warning;
    if (scamType === 'Nội dung chưa thấy dấu hiệu lừa đảo') {
      scamType = 'Trùng khớp danh sách chặn cảnh báo';
      summary = impersonation.warning;
    }
  } else if (impersonation.warning && !skipBenignImpersonationEscalation) {
    impersonationWarning = impersonation.warning;
    if (level === 'green') {
      level = 'orange';
      if (scamType === 'Nội dung chưa thấy dấu hiệu lừa đảo') {
        scamType = 'Nhắc tên đơn vị/giao dịch nhạy cảm cần xác minh';
        summary = impersonation.warning;
      }
    }
  }

  const familyChallengeTriggered =
    aiScan.familyChallengeTriggered || detectFamilyImpersonationTrigger(combinedText);

  const dedupedActionSteps = Array.from(
    new Set(actionSteps.map((s) => s.trim()).filter(Boolean))
  );

  const normSummary = summary.trim();
  const normWarning = impersonationWarning.trim();
  const summaryDuplicatesWarning =
    Boolean(normWarning) &&
    (normSummary === normWarning || normSummary.includes(normWarning));

  const replyLines = [
    summaryDuplicatesWarning ? `⚠️ ${normSummary}` : normSummary,
  ];
  if (normWarning && !summaryDuplicatesWarning) {
    replyLines.push(`⚠️ ${normWarning}`);
  }
  if (dedupedActionSteps.length > 0) {
    replyLines.push('', 'Cần làm gì:', ...dedupedActionSteps.map((s) => `- ${s}`));
  }

  return {
    ...aiScan,
    alertLevel: level,
    scamType,
    summary,
    visualEvidence: evidence,
    extractedEntities: {
      urls: mergedUrls,
      phones: mergedPhones,
      bankAccounts: mergedAccounts,
      qrPayload: qrPayload || aiScan.extractedEntities?.qrPayload || '',
    },
    actionSteps: dedupedActionSteps,
    receiptForensics,
    vietQr: parsedVietQr,
    familyChallengeTriggered,
    impersonationWarning,
    reply: replyLines.join('\n'),
  };
}
