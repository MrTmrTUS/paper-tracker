# Quản lý đăng bài báo (bản MVP 1)

App gọn nhẹ để theo dõi việc viết và nộp bài báo: mục tiêu theo tháng, ngày làm, ngày nộp, sản phẩm, thông tin, người tham gia, phí nộp và tiền thưởng mục tiêu. Dữ liệu do bạn tự nhập.

Có 2 cách dùng, giao diện giống hệt nhau:

| Cách dùng | Mở ở đâu | Dữ liệu lưu ở đâu |
|---|---|---|
| **Bản web** (GitHub Pages) | https://mrtmrtus.github.io/paper-tracker/ | Trong trình duyệt bạn đang dùng (localStorage) |
| **Chạy trên máy** (Windows) | Bấm đúp `chay.bat` | Tệp `data\papers.db` (SQLite) cạnh app |

Hai nơi lưu tách riêng nhau. Muốn chuyển dữ liệu qua lại: bấm **Sao lưu** ở bên này (tải về tệp `.json`), rồi **Khôi phục** ở bên kia.

## Tính năng bản 1

- **Mục tiêu tháng**: đặt số bài cần nộp, thanh tiến độ “đã nộp / mục tiêu”, ghi chú mục tiêu.
- **Tổng quan năm**: 12 cột nhỏ cho thấy tháng nào đạt, tháng nào còn thiếu; bấm vào để xem tháng đó.
- **Từng bài**: tên bài / sản phẩm, loại sản phẩm (Scopus Q1…, hội nghị…), tạp chí và link, trạng thái, ngày bắt đầu làm, ngày nộp, tháng tính mục tiêu, người tham gia (họ tên + vai trò), phí nộp, thưởng mục tiêu, thông tin / ghi chú.
- **Trạng thái**: Đang viết → Đã nộp → Đang phản biện → Sửa bài → Được chấp nhận → Đã đăng (hoặc Bị từ chối). Mọi trạng thái từ “Đã nộp” trở đi được tính là đã nộp cho mục tiêu.
- **Số liệu**: số bài đang viết / đã nộp / được chấp nhận, tổng phí nộp, thưởng đã đạt (bài được chấp nhận hoặc đã đăng) so với thưởng dự kiến.
- Tìm kiếm, lọc theo trạng thái, xem theo tháng hoặc tất cả.
- **Xuất Excel** (CSV, mở được bằng Excel, giữ đúng tiếng Việt), **Sao lưu / Khôi phục** toàn bộ dữ liệu.
- Tự theo chế độ sáng/tối của máy.

Mẹo: khi nhập ngày nộp, app tự chuyển trạng thái sang “Đã nộp” và tính bài vào tháng của ngày nộp. Bạn vẫn đổi lại được ô “Tính vào mục tiêu tháng”.

## Dùng bản web

Mở https://mrtmrtus.github.io/paper-tracker/ là dùng được ngay, không cần cài gì.

Lưu ý:
- Dữ liệu nằm trong trình duyệt của máy đó. Đổi máy, đổi trình duyệt, hay xóa dữ liệu duyệt web thì sẽ không thấy. Hãy bấm **Sao lưu** định kỳ và giữ tệp `.json`.
- Dữ liệu không gửi lên GitHub hay bất kỳ máy chủ nào.

## Chạy trên máy Windows

1. Cài **Python 3.8 trở lên** từ https://www.python.org/downloads/ (lúc cài nhớ tick ô **Add python.exe to PATH**). App không cần cài thêm thư viện nào.
2. Tải mã về: trên trang repo bấm **Code → Download ZIP**, giải nén ra một thư mục (ví dụ `D:\QuanLyBaiBao`). Hoặc nếu có Git:
   ```
   git clone https://github.com/MrTmrTUS/paper-tracker.git
   ```
3. Bấm đúp **`chay.bat`**. Trình duyệt tự mở trang http://127.0.0.1:8770/.
4. Để cửa sổ đen (console) mở trong lúc dùng. Đóng cửa sổ đó là tắt app.

Chạy bằng dòng lệnh (PowerShell) nếu muốn:

```
py app.py                      # mở app
py app.py --port 8771          # đổi cổng nếu 8770 đang bận
py app.py --db D:\BaiBao\du-lieu.db   # lưu dữ liệu ở chỗ khác (ví dụ thư mục OneDrive)
py app.py --no-browser         # không tự mở trình duyệt
```

App chỉ nghe ở `127.0.0.1`, nên máy khác trong mạng không truy cập được.

### Cập nhật lên bản mới

- Dùng Git: mở thư mục app, chạy `git pull`.
- Dùng ZIP: tải ZIP mới, giải nén đè lên thư mục cũ. Thư mục `data\` (chứa dữ liệu) không có trong ZIP nên không bị ghi đè.
- Trước khi cập nhật nên bấm **Sao lưu** cho chắc.

## Cấu trúc mã

```
app.py            Máy chủ nhỏ (thư viện chuẩn Python) + SQLite, phục vụ thư mục docs/
chay.bat          Mở app trên Windows
docs/             Giao diện web (GitHub Pages phục vụ thư mục này)
  index.html, style.css
  store.js        Lớp dữ liệu: tự chọn SQLite (khi chạy app.py) hoặc trình duyệt (bản web)
  app.js          Giao diện
tests/
  test_app.py     Kiểm tra máy chủ:  py -m unittest discover -s tests
  ui_smoke.js     Kiểm tra giao diện bằng jsdom:  npm i jsdom && node tests/ui_smoke.js
```

Dữ liệu trong SQLite: bảng `articles` (mỗi bài), `participants` (người tham gia của từng bài), `goals` (mục tiêu theo tháng), `meta` (phiên bản lược đồ). Bài đã có sẵn cột `journal_name` và `journal_url` để bản 2 tra trang tạp chí và tìm template.

## Hướng phát triển (bản 2)

- Nhập tên tạp chí → tra trang tạp chí, tìm template và hướng dẫn cho tác giả theo yêu cầu của tạp chí.
