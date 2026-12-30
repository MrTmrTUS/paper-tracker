<p align="center"><img src="docs/brand/logo-full.png" alt="Keel &amp; Needle Academic Press" width="200"></p>

# Keel & Needle · Quản lý đăng bài báo (bản 2)

*Evidence sets the course.*

App gọn nhẹ để theo dõi việc viết và nộp bài báo: mục tiêu theo tháng, ngày làm, ngày nộp, sản phẩm, thông tin, người tham gia, phí nộp và tiền thưởng mục tiêu. Dữ liệu do bạn tự nhập.

Có 3 cách dùng, giao diện giống hệt nhau:

| Cách dùng | Mở ở đâu | Dữ liệu lưu ở đâu |
|---|---|---|
| **Dùng chung cho nhóm** | https://mrtmrtus.github.io/paper-tracker/ (khi đã điền `docs/config.js`) | Supabase (cơ sở dữ liệu trên mạng, gói miễn phí), **đã mã hóa bằng mật khẩu nhóm**. Mỗi người đăng nhập bằng email, chỉ thành viên được quản trị thêm vào mới vào được |
| **Bản web cá nhân** | Cùng link trên, khi `docs/config.js` để trống | Trong trình duyệt bạn đang dùng (localStorage) |
| **Chạy trên máy** (Windows) | Bấm đúp `chay.bat` | Tệp `data\papers.db` (SQLite) cạnh app |

Các nơi lưu tách riêng nhau. Muốn chuyển dữ liệu qua lại: bấm **Sao lưu** ở bên này (tải về tệp `.json`), rồi **Khôi phục** ở bên kia.

## Tính năng bản 1

- **Mục tiêu tháng**: đặt số bài cần nộp, thanh tiến độ “đã nộp / mục tiêu”, ghi chú mục tiêu.
- **Biểu đồ 12 tháng**: mỗi tháng một cột hai màu, phần nhạt là mục tiêu, phần đậm là số bài đã nộp, cùng một thang số bên trái; bấm vào để xem tháng đó. Kéo thanh trượt hoặc bấm ‹ › để xem các tháng trước và sau, kể cả sang năm mới.
- **KPI nhân sự** (Quản trị và Boss): mỗi người phụ trách viết hoặc tham gia bao nhiêu bài, bao nhiêu bài đang viết, đã nộp, cần sửa, được chấp nhận / đăng, bị từ chối, bao nhiêu bài Q1–Q2, bao nhiêu bài quá hạn và tỉ lệ làm đúng hạn. Lọc theo người, vai trò và khoảng tháng; bấm một người để xem từng bài; xuất Excel. Không có số tiền trong bảng này.
- **Tác giả chính / tác giả liên hệ**: mỗi người tham gia có hai ô tick (một người tick được cả hai; bài cũ ghi vai trò "Tác giả chính", "Tác giả liên hệ" thì tự nhận). Trang chính có khối **Bài theo hạng báo của tác giả chính và tác giả liên hệ**: mỗi người một hàng, đếm số bài Q1, Q2, Q3, Q4, Khác ở từng vai trò; lọc bài đã nộp, đã chấp nhận hoặc mọi bài; bấm một người để xem từng bài; xuất Excel.
- **Bảng theo dõi**: rộng gần hết màn hình, có cột Abstract và Ghi chú (rút gọn 4 dòng, rê chuột để xem hết). Nút **Cột hiển thị** bật tắt hai cột này hoặc hiện đầy đủ nội dung; lựa chọn được nhớ trên máy.
- **Từng bài**: tên bài / sản phẩm, abstract, loại sản phẩm (Scopus Q1…, hội nghị…), tạp chí và link, trạng thái, ngày bắt đầu làm, ngày nộp, tháng tính mục tiêu, người tham gia (họ tên + vai trò), phí nộp, thưởng mục tiêu, thông tin / ghi chú.
- **Trạng thái và tiến độ**: xem mục “Quản lý tiến độ”. Mọi trạng thái từ “Đã nộp” trở đi được tính là đã nộp cho mục tiêu.
- **Số liệu**: số bài đang viết / đã nộp / được chấp nhận, tổng phí nộp, thưởng đã đạt (bài được chấp nhận hoặc đã đăng) so với thưởng dự kiến.
- Tìm kiếm, lọc theo trạng thái, xem theo tháng hoặc tất cả.
- **Xuất Excel** (CSV, mở được bằng Excel, giữ đúng tiếng Việt), **Sao lưu / Khôi phục** toàn bộ dữ liệu.
- Tự theo chế độ sáng/tối của máy.

Mẹo: khi nhập ngày nộp, app tự chuyển trạng thái sang “Đã nộp” và tính bài vào tháng của ngày nộp. Bạn vẫn đổi lại được ô “Tính vào mục tiêu tháng”.

## Tính năng bản 2: tra tạp chí, quy định, template

- Bấm **Tra tạp chí** (góc trên), hoặc nút **Tra** cạnh ô Tạp chí khi đang nhập bài. Gõ tên tạp chí (tiếng Anh) hoặc ISSN (VD `2352-4847`).
- App tra trong dữ liệu mở [OpenAlex](https://openalex.org) (nếu OpenAlex lỗi hoặc không thấy thì thử [Crossref](https://www.crossref.org)) và cho thấy: nhà xuất bản, ISSN, truy cập mở / DOAJ, phí đăng **APC** (USD) nếu có, h-index, chủ đề chính.
- **Cảnh báo tạp chí giả mạo**: tạp chí bị OpenAlex đánh dấu nghi giả mạo (hijacked) hiện chữ đỏ, cả trong danh sách bài.
- **Quy định & template**: link thẳng tới trang hướng dẫn tác giả khi suy ra được từ trang chủ tạp chí (Elsevier, Springer, MDPI, Taylor & Francis, Wiley), IEEE Author Center và template IEEE / MDPI, template trên Overleaf, xếp hạng Scimago (Q1–Q4), DOAJ. Link ghi “tìm kiếm” là link tìm, không phải trang chính thức.
- Bấm **Dùng cho bài này**: app điền sẵn tên tạp chí, link trang chủ và lưu thông tin tạp chí kèm bài (thẻ thông tin hiện trong form bài). Có thể tick **Ghi APC vào phí nộp** và nhập tỉ giá để quy APC ra đồng.
- **Thời gian xử lý & tỉ lệ chấp nhận** (trong kết quả tra và trong thẻ tạp chí của bài): ngày tới quyết định đầu tiên (first decision), ngày tới phản biện đầu tiên (first review), ngày từ nộp tới chấp nhận, ngày từ chấp nhận tới đăng, tỉ lệ chấp nhận (%).
  - Nút **Ước tính từ Crossref** tính trung vị “từ nộp tới chấp nhận” và “từ chấp nhận tới đăng” từ ngày nhận / ngày chấp nhận / ngày đăng của tối đa 100 bài mới nhất (chỉ gửi ISSN đi). Chỉ có kết quả khi nhà xuất bản công bố các ngày này (nhiều tạp chí Springer, Taylor & Francis có; Elsevier thường không).
  - Quyết định đầu tiên, phản biện đầu tiên và tỉ lệ chấp nhận không có trong dữ liệu mở: lấy từ trang tạp chí (mục Journal metrics / Insights) rồi nhập vào. Số đã nhập được dùng lại khi tra lại tạp chí cùng ISSN.
- Xuất Excel có thêm cột ISSN, Nhà xuất bản và các số liệu thời gian ở trên.

Về dữ liệu: chỉ chữ bạn gõ ở ô tra cứu được gửi tới OpenAlex / Crossref, và chỉ khi bạn bấm Tra. Không gửi tên bài, người tham gia hay dữ liệu bài nào. Ở chế độ dùng chung, thông tin tạp chí gắn vào bài được mã hóa như các ô khác. Phí và quy định có thể đã đổi: luôn đọc trang chính thức của tạp chí trước khi nộp. OpenAlex cho tra miễn phí không cần khóa, giới hạn khoảng 100 lần tra theo tên mỗi ngày cho mỗi mạng (tra theo ISSN không tính).

## Dùng chung cho nhiều người (Supabase)

Làm một lần, khoảng 10 phút:

1. **Tạo dự án Supabase.** Vào https://supabase.com, đăng ký (có thể đăng nhập bằng GitHub), bấm **New project**, chọn gói **Free**, vùng **Southeast Asia (Singapore)**, đặt mật khẩu cơ sở dữ liệu rồi tạo.
2. **Tạo bảng và phân quyền.** Trong dự án, mở **SQL Editor → New query**, dán toàn bộ nội dung tệp [`supabase/setup.sql`](supabase/setup.sql). Ở dòng cuối, thay `email-cua-ban@example.com` bằng email của bạn (bạn sẽ là quản trị), rồi bấm **Run**.
3. **Khai báo địa chỉ web.** Mở **Authentication → URL Configuration**. Ô **Site URL** điền `https://mrtmrtus.github.io/paper-tracker/`, và thêm đúng địa chỉ đó vào **Redirect URLs**. Bước này để link xác nhận email và link đặt lại mật khẩu quay về đúng app.
4. **Nối app với Supabase.** Mở **Project Settings → API** (hoặc nút **Connect**), chép **Project URL** và khóa **anon public** (hoặc **publishable**). Trên GitHub, mở tệp `docs/config.js`, bấm biểu tượng bút chì, dán 2 giá trị vào, bấm **Commit changes**. Khoảng 1 phút sau GitHub tự cập nhật trang.
   - Tuyệt đối **không** dán khóa `service_role` hay `secret`: khóa đó bỏ qua mọi phân quyền. App sẽ từ chối chạy nếu thấy loại khóa này.
   - Khóa anon / publishable được thiết kế để nằm công khai trên web; dữ liệu được bảo vệ bằng phân quyền ở bước 2.
5. **Đăng nhập lần đầu.** Mở link app, bấm **Tạo tài khoản** bằng đúng email ở bước 2, mở hộp thư bấm link xác nhận, rồi đăng nhập.
6. **Tạo mật khẩu nhóm.** Lần đầu quản trị đăng nhập, app yêu cầu tạo **mật khẩu nhóm** (ít nhất 10 ký tự). Đây là mật khẩu dùng để mã hóa dữ liệu, khác với mật khẩu đăng nhập. Ghi lại ở chỗ an toàn (ví dụ trình quản lý mật khẩu).
7. **Thêm người khác (tab Quản trị).** Bấm **Quản trị** (góc trên). Nhập email, tên, chọn Thành viên, Boss hoặc Quản trị, để tick **Gửi email mời** rồi bấm **Thêm**. Người được mời nhận email có link đăng nhập một lần: bấm vào là có tài khoản, app gợi ý đặt mật khẩu đăng nhập. Nếu email mời chưa tới, bấm **Sao chép lời mời** và gửi qua Zalo / tin nhắn; họ mở link, bấm **Tạo tài khoản** bằng đúng email đó. Ô **Lời mời gửi kèm** cho bạn tự soạn lời nhắn (ví dụ “Chào anh, mời anh vào team…”): app gửi lời nhắn đó trong một email riêng kèm link vào app, qua hàm gửi mail của nhóm (cần cài phần **Gửi email nhắc việc** bên dưới), rồi vẫn gửi email đăng nhập một lần như thường; app nhớ lời nhắn cho lần mời sau, và **Sao chép lời mời** cũng có sẵn lời nhắn. Báo mật khẩu nhóm cho họ qua kênh riêng (gặp trực tiếp, gọi điện), đừng gửi chung với link.

Trong tab **Quản trị** bạn còn: đổi quyền (Thành viên / Boss / Quản trị), gửi lại email mời, gỡ thành viên, xem ai **Đã tham gia** / **Chưa tham gia**, và đổi mật khẩu nhóm. Không cần mở Supabase. (Cột trạng thái cần bản `setup.sql` mới nhất: nếu bạn đã chạy bản cũ, chạy lại cả tệp một lần, dữ liệu không mất.)

Ai đăng nhập mà chưa có trong danh sách thành viên sẽ thấy thông báo “Chưa được thêm vào nhóm” và không xem được gì. Mỗi bài ghi lại ai sửa gần nhất.

### Vai trò và phân quyền

| Quyền | Xem bài | Thêm, xóa bài, đặt mục tiêu | Phí nộp, thưởng, thuế | Chi nhân sự, nhận ròng | Quản lý thành viên |
|---|---|---|---|---|---|
| **Quản trị** | Mọi bài | Có | Có | Có | Có, cấp được mọi quyền |
| **Boss** | Mọi bài | Có | Có | **Không** | Có, nhưng không cấp, sửa hay gỡ quyền Quản trị |
| **Thành viên** | **Chỉ bài được giao** | Không (chỉ cập nhật bài được giao) | Không | Không | Không |

**Giao bài:** khi khai bài, ở mục **Người tham gia** và **Người phụ trách** chọn người từ danh sách thành viên (chọn **Người ngoài nhóm…** cho đồng tác giả ngoài nhóm). Bài lưu theo email, tên luôn hiện theo danh sách thành viên mới nhất; bảng Chi nhân sự và email nhắc cũng gom theo người đó. Chỉ **Quản trị** sửa được tên thành viên (nút **Sửa tên** trong tab Quản trị); email thì không sửa được. Người phụ trách ở mục Tiến độ cũng được tính là được giao. Người tham gia có tên trùng tên một thành viên trong tab Quản trị cũng tự được giao, nên bài cũ không cần khai lại: quản trị mở app một lần là app tự cập nhật.

Việc chặn nằm trên máy chủ (Supabase), không chỉ ẩn trên giao diện: thành viên thường không tải được bài không có email của mình, cũng không tự thêm mình vào bài khác được. Chi trả cho từng người lưu ở bảng riêng `paper_staffpay`, chỉ tài khoản Quản trị đọc được.

**Cập nhật từ bản trước:** mở **SQL Editor**, dán và chạy lại toàn bộ `supabase/setup.sql` mới nhất (chạy lại an toàn, dữ liệu không mất, không cần sửa email ở cuối tệp). Sau đó **quản trị mở app một lần** để app chuyển chi trả cũ sang bảng riêng và giao bài theo người tham gia, rồi mới cấp quyền Boss cho ai.

### Quản lý tiến độ

Mỗi bài có các **mốc**: ngày có ý tưởng, bắt đầu viết, dự kiến xong bản thảo, xong bản thảo, dự kiến nộp, ngày nộp, ngày chấp nhận, ngày đăng; và các **vòng sửa (revise)**: ngày nhận yêu cầu, loại (minor / major), hạn nộp lại, ngày đã nộp lại, ghi chú. Một bài có thể có nhiều vòng sửa.

**Trạng thái**: Ý tưởng → Đang viết → Đã nộp, chờ xét → Đang phản biện → Cần sửa (revise) → Đã nộp bản sửa, chờ → Được chấp nhận → Đã đăng (hoặc Bị từ chối). Khi nhập ngày, app tự gợi ý trạng thái tiếp theo (chỉ tiến lên, không lùi); vẫn đổi tay được.

Khung **Việc sắp tới** ở đầu trang liệt kê các hạn còn mở trong 30 ngày (xong bản thảo, nộp bài, nộp bản sửa), hạn quá hạn hiện đỏ; bấm vào để mở bài. Cột trạng thái trong bảng cũng ghi hạn gần nhất của từng bài.

### Đăng nhập bằng Google

Trang đăng nhập có nút **Đăng nhập bằng Google** khi Supabase đã bật Google. Người được mời bấm nút, chọn tài khoản Google **cùng email được mời** là vào nhóm (vẫn cần mật khẩu nhóm như mọi người). Google khác email thì đăng nhập được nhưng không thấy dữ liệu, vì chỉ email có trong danh sách thành viên mới xem được.

Bật Google (Quản trị làm một lần):

1. **Google Cloud:** vào [console.cloud.google.com](https://console.cloud.google.com), tạo một project (vd `keel-needle`). Mở **Google Auth Platform** → **Branding**: đặt tên app, email hỗ trợ. **Audience**: chọn **External**, rồi bấm **Publish app** để ai có tài khoản Google cũng đăng nhập được. **Data Access**: thêm `openid` (email, profile có sẵn).
2. **Clients** → **Create client** → loại **Web application**. *Authorized JavaScript origins*: `https://mrtmrtus.github.io`. *Authorized redirect URIs*: dán địa chỉ callback chép từ Supabase (dạng `https://<mã-dự-án>.supabase.co/auth/v1/callback`). Bấm **Create**, chép **Client ID** và **Client secret**.
3. **Supabase:** Authentication → **Sign In / Providers** → **Google** → bật, dán Client ID và Client secret → **Save**. Client secret giữ riêng, không gửi cho ai.
4. Supabase → Authentication → **URL Configuration**: *Site URL* là `https://mrtmrtus.github.io/paper-tracker/`, và *Redirect URLs* có địa chỉ này.

### Bản thảo, revision và gửi duyệt

Có ở bản dùng chung. Cần chạy lại `supabase/setup.sql` (bản mới) một lần: tệp tạo thêm bảng `paper_files`, `paper_reviews` và kho file riêng tư `paper-files` trên Supabase Storage.

1. Mở một bài, xuống mục **Bản thảo, revision và gửi duyệt**. Chọn vòng (Bản nộp lần đầu hoặc Vòng sửa 1, 2…), loại file (bản thảo, bản nộp tạp chí, nhận xét phản biện, thư quyết định, bản sửa, thư trả lời phản biện), chọn file rồi bấm **Tải lên**. Mỗi lần tải là một phiên bản mới v1, v2…, không ghi đè bản cũ.
2. Tick các file cần duyệt, ghi lời nhắn, bấm **Gửi Quản trị duyệt**. Người gửi rút lại được khi chưa có ai duyệt.
3. Quản trị và Boss thấy thẻ **Bài chờ duyệt** ở trang chính. Mở bài, tải file về, ghi nhận xét, bấm **Duyệt nộp** hoặc **Cần sửa thêm**. Người gửi nhận lời nhắc trong app kèm nhận xét.
4. Sau khi duyệt, ai nộp lên tạp chí thì ghi ngày nộp (hoặc ngày nộp lại ở vòng sửa) như trước.

Quyền: thành viên chỉ tải lên và tải xuống file của bài được giao; Quản trị và Boss xem được hết; chỉ Quản trị xóa được file. File và tên file được mã hóa bằng mật khẩu nhóm trước khi tải lên, Supabase không đọc được. Gói miễn phí của Supabase có 1 GB lưu file và mỗi file tối đa 50 MB (app chặn ở 48 MB vì phần mã hóa); file lớn hơn để trên Google Drive và dán link vào ghi chú. KPI nhân sự có thêm số lần gửi duyệt và số lần phải sửa lại.

### Nhắc việc cho người phụ trách

Mỗi bài có ô **Người phụ trách viết** (tên, email). Khung **Việc sắp tới** có mục **Nên nhắc người phụ trách** (chỉ quản trị thấy): các hạn còn 7 ngày trở xuống hoặc đã quá hạn, chưa nhắc trong 2 ngày qua. Nội dung lời nhắc soạn sẵn (tên bài, việc, hạn, link app) và sửa được trước khi gửi. Mỗi gợi ý có:

- **Gửi email** (chế độ dùng chung): gửi thẳng từ app, kèm lời nhắc trong app. Cần cài hàm gửi mail một lần, xem dưới.
- **Gửi email tất cả**: nhắc một lượt mọi việc trong danh sách.
- **Chỉ nhắc trong app**: người phụ trách thấy khung **Lời nhắc cho bạn** khi mở app, bấm **Đã xem**.
- **Mở hộp thư**: mở email soạn sẵn trong hộp thư của bạn (không cần cài gì).
- **Sao chép**: để gửi qua Zalo / tin nhắn.

App ghi lại ngày nhắc của từng hạn để không nhắc trùng. Người nhận email / lời nhắc trong app phải là thành viên nhóm.

**Soạn email nhắc nhiều người:** nút **Soạn email nhắc** ở thẻ Việc sắp tới (Quản trị và Boss) mở một cửa sổ liệt kê người phụ trách các bài chưa xong, kèm hạn gần nhất. Người có việc quá hạn hoặc đến hạn trong 7 ngày được tích sẵn. Soạn tiêu đề và nội dung một lần, dùng `{ten}`, `{bai}`, `{link}` để app tự chèn tên, danh sách bài và link cho từng người; mỗi người nhận một email riêng. Bỏ tích **Chỉ người phụ trách** để thêm người tham gia có email. Chỉ gửi được tới người đã là thành viên nhóm.

#### Gửi email nhắc việc (cài một lần, khoảng 15 phút)

Email gửi qua **Brevo** (miễn phí 300 email/ngày, chỉ cần xác minh địa chỉ người gửi, không cần tên miền riêng) bằng một hàm nhỏ chạy trên Supabase. Hàm chỉ cho **quản trị** gọi và chỉ gửi tới **email thành viên trong nhóm**, nên không bị dùng để gửi thư rác.

1. **Brevo**: đăng ký ở https://www.brevo.com. Vào **Senders, Domains & Dedicated IPs → Senders → Add a sender**, nhập email bạn muốn dùng làm người gửi và xác minh bằng mã gửi về hộp thư đó. Vào **SMTP & API → API Keys → Generate a new API key**, chép khóa (bắt đầu bằng `xkeysib-`). Khóa này chỉ dán vào Supabase ở bước 3, không gửi cho ai.
2. **Bảng lời nhắc**: chạy lại tệp `supabase/setup.sql` mới nhất (hoặc đoạn tạo bảng `paper_reminders` trong đó) ở **SQL Editor**.
3. **Hàm gửi mail**: Supabase → **Edge Functions → Deploy a new function → Via Editor**, đặt tên đúng `send-reminder`, xóa mã mẫu, dán toàn bộ tệp [`supabase/functions/send-reminder/index.ts`](supabase/functions/send-reminder/index.ts), bấm **Deploy**. Giữ nguyên tùy chọn kiểm tra JWT (Verify JWT) đang bật.
4. **Secrets**: **Edge Functions → Secrets**, thêm:
   - `BREVO_API_KEY` = khóa ở bước 1
   - `MAIL_FROM` = email người gửi đã xác minh ở bước 1
   - `MAIL_FROM_NAME` = tên hiển thị, ví dụ `Nhóm bài báo` (không bắt buộc)
   - `ALLOWED_ORIGINS` = `https://mrtmrtus.github.io`
5. Mở app, bấm **Gửi email** ở một gợi ý để thử. Email có địa chỉ trả lời là email của quản trị đã bấm gửi.

Nếu email vào mục Spam: nhờ người nhận đánh dấu “Không phải thư rác”, hoặc xác thực tên miền người gửi trong Brevo (**Senders, Domains → Domains**).

### Ngày đẹp nộp bài (chat với Gemini)

Nút **Ngày đẹp** trên thanh trên (chỉ Quản trị và Boss) mở một tab riêng. Nhập ngày sinh, giờ sinh (nếu biết), giới tính của **tác giả đứng đầu** và khoảng ngày muốn nộp (tối đa 62 ngày). Chọn bài thì app tự điền tên người tham gia đầu tiên và lấy khoảng 2 tuần trước ngày dự kiến nộp.

App tự tính sẵn cho từng ngày: âm lịch (múi giờ Việt Nam, có tháng nhuận), ngày can chi và nạp âm, sao hoàng đạo / hắc đạo, ngày xung hoặc hợp tuổi, giờ hoàng đạo. Bảng này dùng được ngay cả khi chưa kết nối Gemini. Bấm **Bắt đầu chat với Gemini** để AI chọn 3 ngày nên nộp, ngày nên tránh và giờ tốt; câu trả lời hiện dần trong khung **Chat với Gemini**, rồi hỏi tiếp bao nhiêu lượt cũng được (mỗi lượt Gemini đều biết bảng ngày đang hiện). Có nút **Dừng**, **Đoạn chat mới**, **Sao chép** và **Lưu vào ghi chú bài** (lưu cả đoạn chat). Nếu 90 giây chưa có chữ nào, app tự dừng và báo. Nút **Kiểm tra kết nối Gemini** cho biết ngay lỗi nằm ở đâu (chưa cài hàm, sai tên hàm, sai khóa, sai model, hết lượt). Đây chỉ là tham khảo theo phong tục.

Gửi cho Google: ngày sinh, giờ sinh, giới tính và bảng ngày. **Không** gửi tên tác giả, tên bài, tạp chí; app không lưu ngày sinh lên Supabase. Lưu ý: với khóa Gemini miễn phí, Google có thể dùng dữ liệu gửi lên để cải thiện sản phẩm; muốn tránh thì bật trả phí (billing) cho dự án trong Google AI Studio.

#### Kết nối Gemini (làm một lần, khoảng 10 phút)

1. **Lấy khóa:** vào [Google AI Studio](https://aistudio.google.com/apikey), đăng nhập Google, bấm **Create API key**, chép khóa. Khóa này giữ riêng, không dán vào code hay gửi cho ai.
2. **Cài hàm:** Supabase → **Edge Functions** → **Deploy a new function** → **Via Editor**, đặt tên đúng `ask-gemini`, xóa code mẫu, dán toàn bộ tệp [`supabase/functions/ask-gemini/index.ts`](supabase/functions/ask-gemini/index.ts), bấm **Deploy**.
3. **Secrets:** Edge Functions → **Secrets**, thêm `GEMINI_API_KEY` = khóa ở bước 1. `ALLOWED_ORIGINS` = `https://mrtmrtus.github.io` (nếu đã đặt cho hàm gửi mail thì thôi). Tùy chọn `GEMINI_MODEL` để đổi mô hình (mặc định `gemini-3.8-flash`).
4. Mở app, tab **Ngày đẹp**, bấm **Kiểm tra kết nối Gemini**. Báo "Kết nối tốt" là xong. Nếu báo chưa có hàm là chưa cài hoặc sai tên (tên phải đúng `ask-gemini`, đường dẫn hàm phải kết thúc bằng `/functions/v1/ask-gemini`); báo thiếu `GEMINI_API_KEY` là chưa thêm Secret; báo hết lượt là hết lượt miễn phí, chờ một lúc.

**Cập nhật hàm:** khi tệp `index.ts` có bản mới (ví dụ bản có chat), mở hàm `ask-gemini` trên Supabase → **Code** → xóa hết, dán tệp mới → **Deploy**. Secrets giữ nguyên.

Khóa Gemini chỉ nằm ở Secrets trên Supabase; hàm chỉ trả lời người đăng nhập có quyền Quản trị hoặc Boss. Hàm tự viết phần bối cảnh từ các ô đã kiểm tra, dặn Gemini chỉ trả lời về chọn ngày nộp bài, và giới hạn 20 lượt, 4.000 ký tự mỗi câu hỏi.

### Tài chính: chỉ quản trị xem

Phí nộp / phí đăng, thưởng mục tiêu và thuế lưu riêng trong bảng `paper_finance` (Quản trị và Boss đọc được); chi trả cho từng người tham gia lưu trong `paper_staffpay` (chỉ Quản trị). **Nhận ròng** (= thưởng − phí đăng − chi nhân sự − thuế) cần chi nhân sự nên Boss không thấy. Thành viên thường không thấy các ô, cột và thẻ số liệu về tiền, kể cả khi biết mật khẩu nhóm. Thành viên sửa bài cũng không làm mất số tiền quản trị đã nhập.

Ở mục **Tiến độ** của bài có ô **Chi cho người viết** (chỉ Quản trị thấy, nhập được công thức): khoản trả cho người phụ trách viết, cộng vào chi nhân sự cùng chi trả của từng người tham gia.

Bảng **Chi nhân sự** (cuối trang, chỉ Quản trị thấy) gom theo từng người tham gia trong các bài đang xem (theo tháng hoặc tất cả): vai trò, số bài, số bài đã chấp nhận, tổng chi trả; bấm một người để xem từng bài và số tiền, **Xuất Excel** để lấy bảng chi tiết. Danh sách bài cũng có cột **Chi nhân sự**.

Các ô tiền nhập được công thức như Excel: `+ − * / ( )` và `%`, ví dụ `2600*30000`, `(5+3)*1.000.000`, `50000000*10%`. App hiện kết quả ngay dưới ô và giữ nguyên công thức khi mở lại bài.

Ở bản cá nhân và bản chạy trên máy (một người dùng) thì luôn thấy phần tài chính.

### Bảo mật dữ liệu

Có 3 lớp bảo vệ:

1. **Mã hóa ngay trên máy (đầu-cuối).** Tên bài, sản phẩm, tạp chí, link, trạng thái, ngày, người tham gia, chi phí, thưởng, thông tin và mục tiêu tháng đều được mã hóa trong trình duyệt bằng AES-256-GCM trước khi gửi đi. Supabase chỉ lưu chuỗi ký tự đã mã hóa; ai lấy được cả cơ sở dữ liệu (kể cả nhân viên nhà cung cấp) cũng không đọc được nếu không có mật khẩu nhóm.
   - Khóa dữ liệu là một khóa ngẫu nhiên 256 bit, được “bọc” bằng khóa suy ra từ mật khẩu nhóm (PBKDF2-SHA256, 600.000 vòng). Mật khẩu nhóm không bao giờ được gửi đi.
   - Trên mỗi máy, sau khi nhập mật khẩu nhóm một lần, khóa được giữ trong trình duyệt ở dạng không lấy ra được. Bấm **Đăng xuất** là khóa bị xóa khỏi máy.
2. **Phân quyền trên máy chủ.** Chỉ email có trong danh sách thành viên mới đọc/ghi được (kể cả dữ liệu đã mã hóa). Người lạ, kể cả đã có tài khoản, không thấy gì.
3. **Đường truyền HTTPS** giữa trình duyệt và Supabase.

Những gì **không** được mã hóa (cần cho phân quyền và sắp xếp): email và tên thành viên, tháng nào có đặt mục tiêu, số lượng bài, thời điểm tạo/sửa và email người sửa.

Lưu ý quan trọng:
- **Quên mật khẩu nhóm là mất dữ liệu**: không ai, kể cả Supabase hay người viết app, mở lại được. Luôn giữ thêm bản **Sao lưu**.
- Tệp **Sao lưu** và **Xuất Excel** tải về là dữ liệu **chưa mã hóa**. Cất ở chỗ an toàn, đừng gửi lên mạng công khai.
- Đổi mật khẩu nhóm không phải mã hóa lại dữ liệu (chỉ bọc lại khóa). Người bị gỡ khỏi nhóm sẽ bị máy chủ chặn đọc dữ liệu ngay, dù họ còn nhớ mật khẩu nhóm.
- Nên bật xác thực 2 lớp (2FA) cho tài khoản Supabase và GitHub của quản trị, và dùng mật khẩu đăng nhập mạnh.
- Mã nguồn app công khai trên GitHub là bình thường: không có dữ liệu hay mật khẩu nào nằm trong repo.

Lưu ý về gói miễn phí của Supabase:
- Dự án không có ai dùng trong khoảng 1 tuần sẽ bị tạm dừng; vào trang Supabase bấm **Restore** là chạy lại, dữ liệu vẫn còn.
- Email (xác nhận, mời, đặt lại mật khẩu) gửi bằng máy chủ thư có sẵn của Supabase bị giới hạn vài email mỗi giờ. Mời từng đợt nhỏ, hoặc dùng **Sao chép lời mời**. Muốn gửi nhiều hơn, có thể nối máy chủ thư riêng ở **Authentication → Emails → SMTP Settings**.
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
  brand/          Logo, biểu tượng Keel & Needle
  fonts/          Font Lora và Be Vietnam Pro (SIL OFL), đủ dấu tiếng Việt
  config.js       Điền Supabase để dùng chung (để trống = lưu trong trình duyệt)
  store.js        Lớp dữ liệu: tự chọn SQLite (app.py) → Supabase (nếu có config) → trình duyệt
  app.js          Giao diện
  lucky.js        Lịch âm, can chi, hoàng đạo cho tab Ngày đẹp
supabase/
  setup.sql       Bảng (paper_vault, paper_articles, paper_finance, paper_staffpay, paper_goals, paper_reminders, members), phân quyền (RLS), quản trị đầu tiên
  functions/send-reminder/index.ts   Hàm gửi email nhắc việc (Edge Function, qua Brevo)
  functions/ask-gemini/index.ts      Hàm hỏi Gemini tư vấn ngày đẹp (Edge Function)
tests/
  test_app.py         Kiểm tra máy chủ:  py -m unittest discover -s tests
  ui_smoke.js         Kiểm tra giao diện bằng jsdom:  npm i jsdom && node tests/ui_smoke.js
  mock_supabase.py    Supabase giả để kiểm tra bản dùng chung
  ui_cloud_smoke.js   npm i jsdom fake-indexeddb; py tests/mock_supabase.py 54321; node tests/ui_cloud_smoke.js
  test_send_reminder.mjs  node --experimental-strip-types tests/test_send_reminder.mjs
  test_ask_gemini.mjs     node --experimental-strip-types tests/test_ask_gemini.mjs
```

Dữ liệu trong SQLite và Supabase có cùng các trường (trên Supabase các trường nằm trong cột `payload` đã mã hóa). SQLite: bảng `articles` (mỗi bài), `participants` (người tham gia của từng bài), `goals` (mục tiêu theo tháng), `meta` (phiên bản lược đồ). Bài đã có sẵn cột `journal_name` và `journal_url` để bản 2 tra trang tạp chí và tìm template.

## Hướng phát triển (bản 2)

- Nhập tên tạp chí → tra trang tạp chí, tìm template và hướng dẫn cho tác giả theo yêu cầu của tạp chí.
