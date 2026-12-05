# Điểm Danh – Ms. Nghi English

Web + app Android điểm danh và đánh giá học sinh. Chạy trên **Cloudflare Workers + D1**.

- Trang web: https://diemdanh.ledangkhoa199.workers.dev
- Tải app Android: https://diemdanh.ledangkhoa199.workers.dev/app

## Quy trình

1. **Trợ giảng** chọn ngày, giờ học → bấm tên học sinh để ghi **có mặt** (hoặc "✓ Cả lớp có mặt").
   Đi trễ / vắng thì đổi trong phiếu của em đó.
2. Cuối buổi mở từng phiếu để **chấm điểm** (bấm số 1–10), chọn nhanh nhận xét mẫu, **⚡ lấy điểm Web Trả Bài**,
   ghi nhận xét và dặn dò (có nút 🎤 nói bằng tiếng Anh/Việt). Mọi thứ **tự lưu**; mất mạng thì giữ trên máy và tự gửi lại.
3. Hết ngày bấm **📨 Gửi giáo viên**. Trợ giảng vẫn sửa được cho tới khi giáo viên xác nhận.
4. **Giáo viên** (mật khẩu mặc định `130213`):
   - **Duyệt**: xem từng ngày, thống kê theo trợ giảng, sửa, ghi chú, **Xác nhận** (khóa lại).
   - **Nhật ký**: cả tháng, tìm / lọc theo lớp, trạng thái, xác nhận hàng loạt, xuất Excel.
   - **Báo cáo**: tổng hợp theo học sinh theo tháng, ✨ tạo nhận xét tự động, gửi Zalo, in / PDF, Excel.
   - **Học sinh**: thêm học sinh chưa có trên Web Trả Bài, sửa lớp, ghi lưu ý cho trợ giảng, ẩn học sinh nghỉ.
   - **Cài đặt**: tên giáo viên / trung tâm trên phiếu, khung giờ gợi ý, đổi mật khẩu, nhập dữ liệu từ bản Apps Script cũ.

Không có phần lương / học phí.

## Cấu trúc

```
public/index.html   giao diện
public/style.css    kiểu dáng
public/app.js       xử lý trên trình duyệt / app
src/worker.js       API + kết nối D1, Web Trả Bài
schema.sql          cấu trúc dữ liệu (worker tự thêm phần còn thiếu)
wrangler.toml       cấu hình Cloudflare
android/            app Android (WebView, bắt buộc có Internet)
.github/workflows/android.yml   GitHub tự build APK và đăng ở trang Releases
```

## Nguồn dữ liệu

| Biến (wrangler.toml) | Dùng để |
|---|---|
| `TRABAI_URL` | Web Trả Bài `?api=classroom3d` → danh sách học sinh |
| `EDUCHECK_URL` | Apps Script Điểm Danh cũ `?api=attendance` → bài học, điểm trả bài, từ sai; nhập dữ liệu cũ |

Hai link Apps Script phải được triển khai cho **"Bất kỳ ai" (Anyone)**. Dữ liệu được nhớ 10 phút; bấm **⟳ Đồng bộ** để lấy mới.

## Cập nhật trang web

Sửa file trên GitHub (nhánh `main`) → Cloudflare tự build và cập nhật sau khoảng 1 phút.
Nếu Cloudflare báo lỗi *build token*: vào Worker **diemdanh → Settings → Build → API token**, tạo token mới rồi **Retry build**.

Mật khẩu giáo viên đổi ngay trong tab **Cài đặt**. (Hoặc đặt secret `TEACHER_PASS` trên Cloudflare.)
Mã trợ giảng (tuỳ chọn): secret `TA_PIN`.

## App Android

- Mỗi lần thư mục `android/` thay đổi, GitHub Actions build file `DiemDanh.apk` và đăng ở trang **Releases**.
  Link `…/app` luôn tải bản mới nhất. Muốn build lại: tab **Actions → Build app Android (APK) → Run workflow**.
- Giao diện app chính là trang web, nên sửa web là app cập nhật theo, **không cần cài lại app**.
- App chỉ mở khi có Internet; mất mạng sẽ hiện màn hình "Cần kết nối Internet".
- Trong app: 🎤 dùng nhận giọng nói của Android, 📤 gửi Zalo qua bảng chia sẻ, 🖨 in / lưu PDF, Excel lưu vào thư mục Tải xuống.

### Khóa ký app
App được ký bằng **khóa chính thức** (`android/keys/release.jks`, mật khẩu lưu ở secret `ANDROID_KEYSTORE_PASS`). Nếu xoá secret đó, app sẽ quay về khóa tạm (`android/keys/fallback.jks`). Cách đặt lại secret:
vào **Settings → Secrets and variables → Actions → New repository secret**, tên `ANDROID_KEYSTORE_PASS`, giá trị là mật khẩu khóa.
Sau khi đổi khóa, trên điện thoại cần **gỡ app cũ một lần** rồi cài bản mới.
