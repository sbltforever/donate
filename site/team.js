// Cấu hình team. Dùng chung cho trang web (trình duyệt) và chương trình lấy dữ liệu (Node).
// id = shop_id trên Zypage (lấy từ trang zypage.com/<slug>),
// color = màu cố định của từng người (đã kiểm tra phân biệt được cả với người mù màu trên nền tối),
// size = số lượt donate ước tính, chỉ để tải tài khoản ít donate trước.
const TEAM = [
  { slug: 'linhbodoi',    id: '7055', color: '#3987e5', size: 22148 },
  { slug: 'sbcb5van',     id: '85',   color: '#d95926', size: 74961 },
  { slug: 'gatronghoamo', id: '9033', color: '#199e70', size: 2024 },
  { slug: 'koi2k2',       id: '5180', color: '#c98500', size: 17635 },
];
const TEAM_NAME = 'SBLT';
// false = không đưa lời nhắn của người donate lên trang web
const SHOW_MESSAGES = true;

if (typeof module !== 'undefined') module.exports = { TEAM, TEAM_NAME, SHOW_MESSAGES };
