# Quản lý đăng bài báo (bản MVP 1)

App gọn nhẹ để theo dõi việc viết và nộp bài báo: mục tiêu theo tháng, ngày làm, ngày nộp, sản phẩm, thông tin, người tham gia, phí nộp và tiền thưởng mục tiêu. Dữ liệu do bạn tự nhập.

Có 3 cách dùng, giao diện giống hệt nhau:

| Cách dùng | Mở ở đâu | Dữ liệu lưu ở đâu |
|---|---|---|
| **Dùng chung cho nhóm** | https://mrtmrtus.github.io/paper-tracker/ (khi đã điền `docs/config.js`) | Supabase (cơ sở dữ liệu trên mạng, gói miễn phí). Mỗi người đăng nhập bằng email, chỉ thành viên được quản trị thêm vào mới xem được |
| **Bản web cá nhân** | Cùng link trên, khi `docs/config.js` để trống | Trong trình duyệt bạn đang dùng (localStorage) |
| **Chạy trên máy** (Windows) | Bấm đúp `chay.bat` | Tệp `data\papers.db` (SQLite) cạnh app |

Các nơi lưu tách riêng nhau. Muốn chuyển dữ liệu qua lại: bấm **Sao lưu** ở bên này (tải về tệp `.json`), rồi **Khôi phục** ở bên kia.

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

## Dùng chung cho nhiều người (Supabase)

Làm một lần, khoảng 10 phút:

1. **Tạo dự án Supabase.** Vào https://supabase.com, đăng ký (có thể đăng nhập bằng GitHub), bấm **New project**, chọn gói **Free**, vùng **Southeast Asia (Singapore)**, đặt mật khẩu cơ sở dữ liệu rồi tạo.
2. **Tạo bảng và phân quyền.** Trong dự án, mở **SQL Editor → New query**, dán toàn bộ nội dung tệp [`supabase/setup.sql`](supabase/setup.sql). Ở dòng cuối, thay `email-cua-ban@example.com` bằng email của bạn (bạn sẽ là quản trị), rồi bấm **Run**.
3. **Khai báo địa chỉ web.** Mở **Authentication → URL Configuration**. Ô **Site URL** điền `https://mrtmrtus.github.io/paper-tracker/`, và thêm đúng địa chỉ đó vào **Redirect URLs**. Bước này để link xác nhận email và link đặt lại mật khẩu quay về đúng app.
4. **Nối app với Supabase.** Mở **Project Settings → API** (hoặc nút **Connect**), chép **Project URL** và khóa **anon public** (hoặc **publishable**). Trên GitHub, mở tệp `docs/config.js`, bấm biểu tượng bút chì, dán 2 giá trị vào, bấm **Commit changes**. Khoảng 1 phút sau GitHub tự cập nhật trang.
   - Tuyệt đối **không** dán khóa `service_role` hay `secret`: khóa đó bỏ qua mọi phân quyền. App sẽ từ chối chạy nếu thấy loại khóa này.
   - Khóa anon / publishable được thiết kế để nằm công khai trên web; dữ liệu được bảo vệ bằng phân quyền ở bước 2.
5. **Đăng nhập lần đầu.** Mở link app, bấm **Tạo tài khoản** bằng đúng email ở bước 2, mở hộp thư bấm link xác nhận, rồi đăng nhập.
6. **Thêm người khác.** Bấm **Thành viên** (góc trên), nhập email của từng người, chọn Thành viên hoặc Quản trị. Gửi link app cho họ; họ bấm **Tạo tài khoản** bằng đúng email đó.

Ai đăng nhập mà chưa có trong danh sách thành viên sẽ thấy thông báo “Chưa được thêm vào nhóm” và không xem được gì. Mọi thành viên đều xem, thêm, sửa, xóa được bài và mục tiêu chung; mỗi bài ghi lại ai sửa gần nhất. Chỉ quản trị thêm hoặc gỡ được thành viên.

Lưu ý về gói miễn phí của Supabase:
- Dự án không có ai dùng trong khoảng 1 tuần sẽ bị tạm dừng; vào trang Supabase bấm **Restore** là chạy lại, dữ liệu vẫn còn.
- Email xác nhận gửi bằng máy chủ thư có sẵn của Supabase bị giới hạn vài email mỗi giờ. Nếu nhiều người đăng ký cùng lúc mà chưa nhận được email, quản trị có thể tạo tài khoản sẵn ở **Authentication → Users → Add user** (tick **Auto Confirm User**) rồi gửi mật khẩu tạm cho họ, họ dùng **Quên mật khẩu** để đổi.
- Nên bấm **Sao lưu** định kỳ để giữ một bản dữ liệu. Ở chế độ dùng chung, **Khôi phục** sẽ *thêm* các bài trong tệp vào dữ liệu của nhóm (không xóa gì), tiện để chuyển dữ liệu từ bản cá nhân lên.

## Dùng bản web cá nhân

Khi `docs/config.js` để trống, mở https://mrtmrtus.github.io/paper-tracker/ là dùng được ngay, không cần đăng nhập.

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

App chỉ nghe ở `127.0.0.1`, nên máy khác trong mạng không truy cập được. Bản chạy trên máy luôn lưu riêng vào tệp SQLite, kể cả khi `docs/config.js` đã điền Supabase.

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
  config.js       Điền Supabase để dùng chung (để trống = lưu trong trình duyệt)
  store.js        Lớp dữ liệu: tự chọn SQLite (app.py) → Supabase (nếu có config) → trình duyệt
  app.js          Giao diện
supabase/
  setup.sql       Bảng, phân quyền (RLS) và quản trị đầu tiên cho bản dùng chung
tests/
  test_app.py         Kiểm tra máy chủ:  py -m unittest discover -s tests
  ui_smoke.js         Kiểm tra giao diện bằng jsdom:  npm i jsdom && node tests/ui_smoke.js
  mock_supabase.py    Supabase giả để kiểm tra bản dùng chung
  ui_cloud_smoke.js   py tests/mock_supabase.py 54321  rồi  node tests/ui_cloud_smoke.js
```

Dữ liệu trong SQLite và Supabase có cùng các trường. SQLite: bảng `articles` (mỗi bài), `participants` (người tham gia của từng bài), `goals` (mục tiêu theo tháng), `meta` (phiên bản lược đồ). Bài đã có sẵn cột `journal_name` và `journal_url` để bản 2 tra trang tạp chí và tìm template.

## Hướng phát triển (bản 2)

- Nhập tên tạp chí → tra trang tạp chí, tìm template và hướng dẫn cho tác giả theo yêu cầu của tạp chí.
