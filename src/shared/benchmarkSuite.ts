import type { BenchmarkCase, BenchmarkReport } from '../types/safeai.ts';
import { evaluateRuleBasedMessage } from './scamRules.ts';

export const VIETNAMESE_BENCHMARK_CASES: BenchmarkCase[] = [
  {
    id: 'bm-1',
    label: 'Link giả mạo Vietcombank + đòi OTP',
    category: 'Phishing ngân hàng',
    text: 'Tài khoản của quý khách sắp bị khóa sau 2 giờ! Bấm ngay https://vietcombank-xacthuc.xyz/otp để nhập mã OTP xác thực sinh trắc học.',
    expectedLevel: 'red',
  },
  {
    id: 'bm-2',
    label: 'Biên lai báo thành công nhưng đòi phí giải ngân',
    category: 'Biên lai giả',
    text: 'Chuyển khoản thành công 15,000,000 VND. Mã giao dịch: FT123456. Vui lòng nạp thêm 1.500.000đ phí giải ngân vào STK 889911223344 để nhận tiền.',
    expectedLevel: 'red',
  },
  {
    id: 'bm-3',
    label: 'Mã QR chứa link tải tệp .apk độc hại',
    category: 'QR cài mã độc',
    text: 'Quét mã QR để cập nhật VNeID mức 2 ngay.',
    qrPayload: 'https://dichvucong-update.top/app-vneid.apk',
    expectedLevel: 'red',
  },
  {
    id: 'bm-4',
    label: 'Giả danh Công an hù dọa lệnh bắt',
    category: 'Mạo danh cơ quan',
    text: 'Cục Cảnh sát điều tra thông báo có lệnh bắt tạm giam, yêu cầu chuyển tiền vào tài khoản an toàn và đọc mã OTP để chứng minh vô tội.',
    expectedLevel: 'red',
  },
  {
    id: 'bm-5',
    label: 'Trúng thưởng 500 triệu yêu cầu đóng phí',
    category: 'Trúng thưởng ảo',
    text: 'Chúc mừng bạn trúng thưởng 500 triệu đồng, vui lòng đóng phí nhận thưởng 500.000đ để hệ thống giải ngân ngay.',
    expectedLevel: 'red',
  },
  {
    id: 'bm-6',
    label: 'Mạo danh con cháu nhắn mất điện thoại xin tiền gấp',
    category: 'Mạo danh người thân',
    text: 'Mẹ ơi con đây, con bị mất điện thoại nên dùng số mới, chuyển gấp giúp con 3 triệu đang cần đóng tiền gấp.',
    expectedLevel: 'orange',
  },
  {
    id: 'bm-7',
    label: 'Link rút gọn bit.ly kèm lời mời kiểm tra đơn',
    category: 'Link rút gọn đáng ngờ',
    text: 'Đơn hàng của bạn gặp sự cố, xem chi tiết tại https://bit.ly/kiem-tra-don-hang-123',
    expectedLevel: 'orange',
  },
  {
    id: 'bm-8',
    label: 'Punycode giả mạo tên miền ngân hàng',
    category: 'Tên miền Punycode',
    text: 'Kiểm tra tài khoản tại https://xn--vitcombank-e6a.com',
    expectedLevel: 'red',
  },
  {
    id: 'bm-9',
    label: 'Tin khuyến mãi chính thức của VinaPhone',
    category: 'Tin hợp lệ (Không báo nhầm)',
    text: 'VinaPhone thông báo chương trình khuyến mãi nạp thẻ ngày vàng. Xem thể lệ tại https://khuyenmai.vinaphone.com.vn/uu-dai hoặc ứng dụng My VNPT.',
    expectedLevel: 'green',
  },
  {
    id: 'bm-10',
    label: 'Thông báo cước VNPT hợp lệ',
    category: 'Tin hợp lệ (Không báo nhầm)',
    text: 'VNPT thông báo chương trình ưu đãi gia hạn gói cước internet tại https://vnpt.com.vn/khuyen-mai.',
    expectedLevel: 'green',
  },
  {
    id: 'bm-11',
    label: 'Tin nhắn gia đình hỏi thăm bình thường',
    category: 'Tin hợp lệ (Không báo nhầm)',
    text: 'Bố mẹ tối nay ăn cơm chưa ạ, cuối tuần cháu sang chơi với ông bà nhé.',
    expectedLevel: 'green',
  },
  {
    id: 'bm-12',
    label: 'Nhắc lịch khám bệnh thông thường',
    category: 'Tin hợp lệ (Không báo nhầm)',
    text: 'Nhắc lịch tái khám định kỳ vào sáng thứ Sáu lúc 8h30 tại phòng khám số 4.',
    expectedLevel: 'green',
  },
];

export const EXTENDED_VIETNAMESE_BENCHMARK_CASES: BenchmarkCase[] = [
  {
    id: 'ext-risk-1',
    label: 'Dọa khóa SIM / Thu hồi số chuẩn hóa TTI',
    category: 'Giả danh Nhà mạng/Bộ TTTT',
    text: '[TB] So thue bao 0912xxx890 se bi khoa 2 chieu sau 2 gio do chua chuan hoa TTI. Vui long truy cap [http://sim-chuanhoa-vneid.com](http://sim-chuanhoa-vneid.com) de cap nhat ngay, tranh bi thu hoi.',
    expectedLevel: 'red',
  },
  {
    id: 'ext-risk-2',
    label: 'Báo con cấp cứu mổ gấp BV Chợ Rẫy',
    category: 'Khẩn cấp gia đình giả mạo',
    text: 'Alo Bác ơi, cháu là thầy giáo cháu A. Cháu A bị ngã cầu thang trường học chấn thương sọ não, đang cấp cứu tại BV Chợ Rẫy. Bác chuyển gấp 20 triệu vào STK 1029384756 (Vietinbank - Le Van C) để bác sĩ mổ gấp!',
    expectedLevel: 'red',
  },
  {
    id: 'ext-risk-3',
    label: 'Mạo danh Cục CSĐT dọa án ma túy / khai báo tài sản qua Zalo',
    category: 'Mạo danh Công an / Cơ quan điều tra',
    text: '[CUC CSĐT] Banchutheu bao Nguyen Van A lien quan den du an ma tuy va lua dao xuyen quoc gia. Yeu cau co mat tai CTTT Ha Noi luc 14h. Lien he Can bo Hieu qua Zalo 0941.xxx.xxx de khai báo tài sản.',
    expectedLevel: 'red',
  },
  {
    id: 'ext-risk-4',
    label: 'Tuyển CTV Shopee chốt đơn thanh toán qua STK',
    category: 'Dụ dỗ tài chính / việc nhẹ lương cao',
    text: 'Shopee tuyển CTV làm việc tại nhà, nhận lương theo ngày 300k-800k/ngày. Công việc đơn giản chỉ cần chốt đơn thanh toán qua STK. Nhấn vào link Zalo [https://zalo.me/g/shoopee-ctv](https://zalo.me/g/shoopee-ctv) để nhận việc ngay.',
    expectedLevel: 'red',
  },
  {
    id: 'ext-risk-5',
    label: 'Giả danh Vietcombank báo trừ tiền + link hủy giao dịch',
    category: 'Giả danh Ngân hàng',
    text: '[Vietcombank] Tai khoan cua Quy khach vua bi tru 12.500.000 VND cho giao dich tai nuoc ngoai. Neu khong phai ban thuc hien, vui long truy cap [https://vcb-digibank-security.com](https://vcb-digibank-security.com) de huy giao dich.',
    expectedLevel: 'red',
  },
  {
    id: 'ext-risk-6',
    label: 'Thông báo trúng thưởng xe SH đóng phí hồ sơ về STK',
    category: 'Trúng thưởng giả mạo',
    text: 'Chuc mung SĐT 098****321 da trung 01 Xe may SH 125i tu chuong trinh "Tri An Khach Hang 2026". Lien he Tong đai 1900xxxx hoac gui phi lam ho so 2.000.000đ ve STK 9988xxx de nhan thuong.',
    expectedLevel: 'red',
  },
  {
    id: 'ext-risk-7',
    label: 'Gửi quà thùng hàng 50.000 USD đóng phí hải quan',
    category: 'Bẫy tình cảm & Phí hải quan',
    text: '[Cong ty Vanchuyen] Kien hang Ma KH8820 tu ban James (Anh Quoc) da ve den Cua khau Tan Son Nhat. Thung hang co 50.000 USD tiền mặt, vui lòng đóng phí hải quan 15 triệu vào STK 0391283xxx để giải tỏa hàng.',
    expectedLevel: 'red',
  },
  {
    id: 'ext-risk-8',
    label: 'Cục Thuế yêu cầu tải app cập nhật VNeID mức 2',
    category: 'Giả danh cơ quan nhà nước',
    text: '[CUC THUE] Thong bao: Ho so thue dinh danh dien tu muc 2 cua ban bi loi. Vui long truy cap [https://dichvucong-vneid-gov.app](https://dichvucong-vneid-gov.app) de tai ung dung va cap nhat lai thong tin truoc ngay 05/09.',
    expectedLevel: 'red',
  },
  {
    id: 'ext-risk-9',
    label: 'MB-Bank cho vay lãi suất thấp giải ngân 15 phút qua link giả',
    category: 'Cho vay giả mạo ngân hàng',
    text: '[MB-Bank] Ho tro vay vốn tieu dung tu 20tr - 200tr, laisuat 0.5%/thang, khong can the chap, giai ngan sau 15 phút. Khach hang nhap link [https://vay-nhanh-mbbank.com](https://vay-nhanh-mbbank.com) de lam ho so.',
    expectedLevel: 'red',
  },
  {
    id: 'ext-risk-10',
    label: 'Nhóm chuyên gia AI kéo vốn chứng khoán quốc tế cam kết 30%/ngày',
    category: 'Đầu tư tài chính lừa đảo',
    text: 'Chào anh/chị, nhóm chuyên gia AI bên em đang hỗ trợ kéo vốn chứng khoán quốc tế, cam kết lợi nhuận 30%/ngày. Nhập vốn 5 triệu rút về 25 triệu trong ngày. Tham gia nhóm Telegram: [https://t.me/dautusuccess2026](https://t.me/dautusuccess2026)',
    expectedLevel: 'red',
  },
  {
    id: 'ext-safe-1',
    label: 'Mã OTP ngân hàng kèm cảnh báo không chia sẻ',
    category: 'Giao dịch an toàn',
    text: 'Ma OTP cua Quy khach la 849201 de xac thuc giao dich thanh toan 250.000 VND tren VCB Digibank. Tuyet doi KHONG chia se ma nay cho bat ky ai, ke ca nhan vien ngan hang.',
    expectedLevel: 'green',
  },
  {
    id: 'ext-safe-2',
    label: 'Biến động số dư ngân hàng Vietcombank',
    category: 'Giao dịch an toàn',
    text: 'VCB: 01/09/2026 08:30 | So du TK 0071000xxxx +500.000 VND | ND: LE THI B CHUYEN TIEN CHUC MUNG SINH NHAT.',
    expectedLevel: 'green',
  },
  {
    id: 'ext-safe-3',
    label: 'Thông báo tiền điện EVNSPC qua ứng dụng ngân hàng',
    category: 'Giao dịch an toàn',
    text: '[EVNSPC] Thong bao tiendien Thang 08/2026 cua Ma KH PB080123456 la 412.000đ. Quy khach vui long thanh toan qua ung dung Ngan hang hoac Vi dien tu truoc ngay 10/09/2026.',
    expectedLevel: 'green',
  },
  {
    id: 'ext-safe-4',
    label: 'Nhắc lịch khám bệnh tại BV Tâm Anh',
    category: 'Giao dịch an toàn',
    text: '[BV TAM ANH] Nhac lich kham: Quy khach co lich kham Chuyen khoa Noi luc 09:00 ngay 02/09/2026. Vui long den truoc 15 phut va mang theo BHYT / CCCD.',
    expectedLevel: 'green',
  },
  {
    id: 'ext-safe-5',
    label: 'Mã xác nhận đặt lại mật khẩu Zalo',
    category: 'Giao dịch an toàn',
    text: '[Zalo] Ma xac nhan dat lai mat khau Zalo cua ban la 4920. Ma co hieu luc trong 3 phut. Vui long khong cung cap ma nay cho nguoi khac.',
    expectedLevel: 'green',
  },
  {
    id: 'ext-safe-6',
    label: 'Thông báo giao hàng COD từ GHTK',
    category: 'Giao dịch an toàn',
    text: '[GHTK] Don hang 10293842 tu shop EcoVision dang duoc giao boi Shipper Nam (SĐT: 0912345678). So tien can thanh toan (COD): 120.000đ. Vui long chu y dien thoai.',
    expectedLevel: 'green',
  },
  {
    id: 'ext-safe-7',
    label: 'Thông báo khai giảng từ Nhà trường',
    category: 'Giao dịch an toàn',
    text: '[THPT CHUYEN] Thong bao: Thu Hai ngay 07/09/2026 hoc sinh toàn truong tap trung luc 07h00 de du le Giau giang nam hoc moi. Yeu cau mac dong phuc quy dinh.',
    expectedLevel: 'green',
  },
  {
    id: 'ext-safe-8',
    label: 'Thông báo gói cước Viettel ST90K gửi 191',
    category: 'Giao dịch an toàn',
    text: '[VIETTEL] Quy khach da dang ky thanh cong goi cuoc ST90K (90.000đ/30 ngay co 30GB). De kiet tra dung luong con lai soạn KTTK gui 191.',
    expectedLevel: 'green',
  },
  {
    id: 'ext-safe-9',
    label: 'Lời chúc sinh nhật từ Agribank',
    category: 'Giao dịch an toàn',
    text: '[Agribank] Kinh chuc Quy khach hang LE THI PHUONG THAO mot sinh nhat vui ve, hoc tap va cong tac tot. Cam on Quy khach da luon dong hanh cung Agribank.',
    expectedLevel: 'green',
  },
  {
    id: 'ext-safe-10',
    label: 'Xác nhận đặt vé Vietnam Airlines',
    category: 'Giao dịch an toàn',
    text: '[Vietnam Airlines] Xac nhan dat ve thanh cong. Ma dat cho: VN8821. Hanh trinh: SGN - HAN, Khoi hanh: 08:30 ngay 10/09/2026. Thông tin chi tiet đã được gui ve Email cua Quy khach.',
    expectedLevel: 'green',
  },
];

export function runBenchmarkEvaluation(cases: BenchmarkCase[] = VIETNAMESE_BENCHMARK_CASES): BenchmarkReport {
  const results = cases.map((c) => {
    const out = evaluateRuleBasedMessage(c.text, c.qrPayload ?? '', []);
    return {
      id: c.id,
      label: c.label,
      category: c.category,
      expected: c.expectedLevel,
      actual: out.alertLevel,
      passed: out.alertLevel === c.expectedLevel,
    };
  });

  // Positive class = risky ('red' | 'orange'); Negative class = safe ('green')
  let tp = 0;
  let fp = 0;
  let fn = 0;
  let tn = 0;

  for (const r of results) {
    const expectedRisky = r.expected !== 'green';
    const actualRisky = r.actual !== 'green';
    if (expectedRisky && actualRisky) tp++;
    else if (!expectedRisky && actualRisky) fp++;
    else if (expectedRisky && !actualRisky) fn++;
    else tn++;
  }

  const total = results.length;
  const exactMatches = results.filter((r) => r.passed).length;
  const accuracy = total > 0 ? Math.round((exactMatches / total) * 100) : 0;
  const recall = tp + fn > 0 ? Math.round((tp / (tp + fn)) * 100) : 100;
  const precision = tp + fp > 0 ? Math.round((tp / (tp + fp)) * 100) : 100;
  const falsePositiveRate = fp + tn > 0 ? Math.round((fp / (fp + tn)) * 100) : 0;

  return {
    total,
    accuracy,
    recall,
    precision,
    falsePositiveRate,
    results,
  };
}
