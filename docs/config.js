/* Cấu hình dùng chung dữ liệu (Supabase). Để trống = mỗi người lưu riêng trong trình duyệt.
 * Lấy 2 giá trị ở Supabase → Project Settings → API (hoặc nút Connect):
 *   supabaseUrl:     Project URL, dạng https://xxxx.supabase.co
 *   supabaseAnonKey: khóa "anon public" hoặc "publishable" (KHÔNG dùng khóa service_role / secret)
 * Khóa anon/publishable được thiết kế để nằm công khai trên web; dữ liệu được bảo vệ
 * bằng phân quyền trong supabase/setup.sql (chỉ email trong bảng members mới xem được).
 */
window.PAPER_CONFIG = {
  supabaseUrl: "https://qssupxwjkbpgujdsqaop.supabase.co",
  supabaseAnonKey: "sb_publishable_F79zzKZ3IQtZtl5oGk_CKw_lQLvXTS_",
};
