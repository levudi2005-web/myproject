# USaD Account UI

USaD có hai trang chính: trang giới thiệu mở tại `/` và trang tài khoản mở tại `/auth.html`. Giao diện hỗ trợ đăng nhập, đăng ký, khôi phục mật khẩu, ngôn ngữ và chủ đề ở chế độ demo. Không có backend hoặc xác thực thật.

## Công nghệ

- HTML5, CSS3 và JavaScript thuần.
- Không gọi API; dữ liệu biểu mẫu chỉ được xử lý trong trình duyệt, không lưu hoặc gửi đi.

## Cấu trúc

```text
index.html
auth.html
css/style.css
css/about.css
js/github-auth.js
js/about.js
logo.png
logo and words.png
README.md
```

Mây được dựng bằng SVG nội tuyến; logo USaD gốc được giữ nguyên.

## Luồng và chức năng

- Chuyển đổi tiếng Việt/tiếng Anh và giao diện sáng/tối.
- Nhập tên đăng nhập, nhập mật khẩu và hiện/ẩn mật khẩu.
- Nút đăng nhập kiểm tra trường trống rồi mô phỏng kết quả; không xác thực hoặc gửi dữ liệu.
- Màn hình đăng ký kiểm tra trường bắt buộc, email và độ khớp mật khẩu; không tạo tài khoản.
- Màn hình khôi phục mật khẩu kiểm tra email; không gửi email hoặc tạo liên kết đặt lại.
- Các nút Facebook, Google và X trên đăng nhập/đăng ký chỉ hiển thị thông báo; chưa kết nối OAuth.
- Liên kết tạo tài khoản, quên mật khẩu và quay lại đăng nhập chuyển giữa các màn hình tĩnh bằng URL hash.
- Khối đăng nhập, đăng ký và khôi phục mật khẩu dùng bố cục tập trung, sạch và nhất quán.
- Giao diện tương thích màn hình nhỏ, cho phép cuộn dọc khi nội dung vượt chiều cao cửa sổ và tôn trọng cài đặt giảm chuyển động.
- Nội dung VI/EN được xếp chồng trong cùng vùng để đổi ngôn ngữ không làm dịch chuyển bố cục.
- Liên kết liên hệ, điều khoản và chính sách mở hộp thoại; điều khoản/chính sách là bản nháp song ngữ, chưa được rà soát pháp lý. Thông tin chưa được cung cấp hiển thị là “Đang cập nhật”.
- Biểu mẫu dùng `method="post"` và chặn submit trong JavaScript; nếu URL có tham số `username` hoặc `password`, trang xóa các tham số đó khi khởi tạo.

## Chạy dự án

Mở `index.html` trong trình duyệt hoặc chạy máy chủ tĩnh tại thư mục dự án:

```powershell
python -m http.server 8000 --bind 127.0.0.1
```

Sau đó mở <http://localhost:8000>.
