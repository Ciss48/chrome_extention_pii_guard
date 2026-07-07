# PII Guard — Việc cần làm tiếp

Cập nhật: 2026-07-07. Tổng hợp từ buổi review dự án — dùng để giao việc cho phiên làm việc sau. Đây là danh sách "cần làm gì", chưa đi vào chi tiết "làm như thế nào" — khi bắt tay vào từng mục, hãy lập plan chi tiết riêng.

Tham khảo: [`docs/plan.en.md`](docs/plan.en.md) (bản kế hoạch gốc, Phase 0–5), [`extension-v2/docs/cws-audit.md`](extension-v2/docs/cws-audit.md) (checklist trước khi phát hành).

---

## Ưu tiên 1 — Bộ nhận diện PII tiếng Việt (`VN_*`)

**Vấn đề:** Đây là mục tiêu sản phẩm cốt lõi (dự án nhắm tới người dùng Việt Nam) nhưng hiện tại **chưa tồn tại**. Bộ pattern hiện có (`extension-v2/patterns.js`) chỉ là scaffold kiểu Ấn Độ (`IN_AADHAAR`, `IN_PAN`, `IN_GSTIN`...) dùng tạm để có fixture khi build Phase 1.

**Đã kiểm chứng thực tế (không phải chỉ suy đoán):** test tay với CCCD `031203567897` — bị bỏ lọt hoàn toàn. Lý do kép:
- `IN_AADHAAR` yêu cầu ký tự đầu 2-9 → CCCD VN thường bắt đầu bằng `0` (mã tỉnh 001-096) nên trượt ngay ở regex.
- `PHONE_NUMBER` regex có bắt được chuỗi 12 số này, nhưng bị `validators.js:66` loại vì rule "12+ chữ số không có dấu định dạng (`+`, `-`, khoảng trắng...) thì không tính là số điện thoại".

**Cần làm:**
- [x] Thiết kế và thêm pattern `VN_CCCD`/`VN_CMND` (số căn cước/CMND) — có kiểm tra cấu trúc thật (mã tỉnh, mã thế kỷ/giới tính, năm sinh) để giảm false positive, không chỉ regex 12 số suông. → `isValidVnCccd`; `VN_CMND` context-gated (không có checksum). Bắt đúng CCCD `031203567897` từng bị bỏ lọt.
- [x] Thêm `VN_MST` (mã số thuế cá nhân/doanh nghiệp). → checksum mod-11 (`isValidVnMst`), đã đối chiếu với ≥5 MST doanh nghiệp thật (FPT/Viettel/Vingroup/Vinamilk/Techcombank).
- [x] Thêm `VN_BHXH` (số bảo hiểm xã hội). → context-gated (không có checksum công khai).
- [x] Thêm `VN_VEHICLE_REG` (biển số xe VN). → `isValidVnPlateProvince` (mã tỉnh 11–99).
- [x] Xem xét hộ chiếu VN, số tài khoản ngân hàng VN nếu có quy tắc/checksum khả thi. → thêm `VN_PASSPORT` (`[A-Z]\d{7}`); **số tài khoản ngân hàng: ngoài phạm vi** (không có checksum toàn quốc).
- [x] Rà lại toàn bộ pattern set để tránh xung đột/overlap giữa `VN_*` mới và `PHONE_NUMBER`/`IN_*` cũ (rule 12-số-không-định-dạng ở `validators.js`). → `isValidPhone` loại 12-số khi khớp `isValidVnCccd`; `VN_*` xếp trước `PHONE_NUMBER` để `overlapResolver` giữ nhãn cụ thể hơn.
- [x] Cân nhắc: giữ lại `IN_*` scaffold hay bỏ hẳn. → **Đã chốt: bỏ hẳn** toàn bộ `IN_*` (patterns, validators Verhoeff/Aadhaar/PAN/UPI, fixtures, selfcheck).
- [x] Thêm entity mới vào `ENTITY_LABELS`, popup entity toggle, và fixture test (`tests/fixtures/structured.json`) + unit test tương ứng. → popup toggle tự sinh từ `ENTITY_LABELS`; precision 1.0 (29 TP, 0 FP).

> **Còn tồn (chuyển phase sau):** định dạng SĐT kiểu VN 4-3-3/dấu chấm (`0912 345 678`, `0912.345.678`) chưa bắt được vì regex `PHONE_NUMBER` chung cần nhóm 4 số cuối — hoãn theo `docs/plan.en.md` §1.4.

---

## Ưu tiên 2 — Hoàn thiện E2E test (Playwright)

**Vấn đề:** Cơ chế chặn Paste/Enter-Send/Copy-restore đã đọc code xác nhận đúng logic, và đã test tay thành công (email + SĐT), nhưng **tự động hoá kiểm chứng còn thiếu nhiều** — rủi ro là 4 site (ChatGPT/Claude/Gemini/Grok) hay đổi giao diện, selector có thể lỗi thời bất cứ lúc nào mà không ai biết.

Hiện trạng: chỉ có 1 kịch bản (`tests/e2e/chatgpt.spec.mjs` — paste trên ChatGPT). Xem TODO đã ghi sẵn ở `tests/e2e/README.md`.

**Cần làm:**
- [ ] Viết E2E cho paste trên Claude, Gemini, Grok (không chỉ ChatGPT).
- [ ] Viết E2E cho luồng gõ-tay-rồi-Enter/Send (typed-send guard) — bấm lần 1 bị chặn + ghi đè, bấm lần 2 mới gửi thật.
- [ ] Viết E2E cho copy-restore round-trip (copy câu trả lời AI chứa placeholder → paste chỗ khác → ra đúng giá trị gốc).
- [ ] Xác nhận cơ chế "selector miss" cảnh báo (banner) thực sự bắn ra khi selector 1 site nào đó không còn khớp.

---

## Ưu tiên 3 — Giới hạn phạm vi site hỗ trợ

**Vấn đề:** Hiện chỉ chạy cứng trên 4 domain khai trong `manifest.json` (chatgpt.com, claude.ai, gemini.google.com, grok.com). Mục **"Sites"** trong popup dễ gây hiểu lầm — nó chỉ là công tắc bật/tắt bảo vệ *trong 4 domain đã được cấp quyền sẵn*, **không** giúp người dùng tự thêm một chatbot mới nào khác (vì Chrome cần host permission khai báo trước, và code chưa có `chrome.scripting.registerContentScripts` để đăng ký động).

**Cần làm:**
- [ ] Quyết định: có cần hỗ trợ "thêm site tuỳ ý" thật sự không (đăng ký content script động), hay chấp nhận giới hạn 4 site cố định là chủ đích sản phẩm.
- [ ] Nếu cần mở rộng: cập nhật README/popup copy cho đúng với khả năng thật (tránh gây hiểu lầm cho người dùng), hoặc triển khai `chrome.scripting.registerContentScripts` theo đúng blueprint đã có sẵn trong `docs/plan.en.md` (mục Reference Architecture).

---

## Ưu tiên 4 — Hoàn thiện trước khi phát hành (Phase 3 dở dang)

- [ ] **Accessibility**: kiểm chứng điều hướng bàn phím + screen reader cho popup/toast/undo (chưa có bằng chứng đã test).
- [ ] **Send-UX A/B**: hiện mặc định "block-once" (chặn lần 1, gửi lại lần 2). Bản kế hoạch có đề xuất phương án thay thế "inline-mask + diff toast" nhưng chưa đo dữ liệu thực tế để chốt phương án nào tốt hơn.
- [ ] **Paranoid mode / fail-closed khi NER timeout**: có cấu hình (`blockOnUncertain`) trong code, cần xác nhận lại hoạt động đúng và có test.
- [ ] **CWS audit checklist** (`extension-v2/docs/cws-audit.md`): còn 3 mục "Manual Ship Checks" chưa tick, phần "Reviewer Sign-off" còn trống → **chưa đủ điều kiện nộp Chrome Web Store**, hiện chỉ cài được kiểu thủ công (load unpacked).

---

## Không nằm trong phạm vi hiện tại (chủ đích chưa làm, không phải bug)

- Backend Presidio (Phase 4) — tuỳ chọn, cho NER chính xác hơn, chưa build.
- Hỗ trợ Firefox, quét file/ảnh đính kèm, quét nội dung AI trả lời dạng streaming, hỗ trợ công cụ CLI (Phase 5) — kế hoạch tương lai.

---

## Gợi ý thứ tự làm

1. Ưu tiên 1 (bộ `VN_*`) — vì đây là mục tiêu sản phẩm cốt lõi và đã có bằng chứng thất bại thực tế.
2. Ưu tiên 2 (E2E) — để có lưới an toàn khi sửa Ưu tiên 1 và các thay đổi sau này.
3. Ưu tiên 4 (checklist phát hành) — làm trước khi cân nhắc nộp Chrome Web Store.
4. Ưu tiên 3 (phạm vi site) — quyết định sản phẩm, có thể làm song song hoặc sau.
