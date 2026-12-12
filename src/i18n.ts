import vscode from 'vscode';
import { getLanguage } from './config';

/**
 * Lightweight i18n module — zero dependencies, follows VS Code display language or user preference.
 *
 *  - auto                   → Follows VS Code display language
 *  - en                     → Force English
 *  - vi                     → Force Vietnamese
 */

let cachedIsVi: boolean | undefined;
let lazyVscodeLanguage: string | undefined;

// Cache the resolved locale to avoid a `getConfiguration()` IPC round-trip on
// every `t()` call (rendering a model list / sidebar calls it dozens of times).
// Invalidate on setting change; VS Code display-language changes require a
// reload, so computing `vscode.env.language` once is safe.
const configListener = vscode.workspace?.onDidChangeConfiguration?.((event) => {
	if (event.affectsConfiguration('dc-ai-copilot.language')) {
		cachedIsVi = undefined;
	}
});

function isVi(): boolean {
	if (cachedIsVi !== undefined) {
		return cachedIsVi;
	}
	const configured = getLanguage();
	if (configured === 'vi') {
		cachedIsVi = true;
		return true;
	}
	if (configured === 'en') {
		cachedIsVi = false;
		return false;
	}
	if (lazyVscodeLanguage === undefined) {
		lazyVscodeLanguage = vscode.env?.language?.toLowerCase() || 'en';
	}
	cachedIsVi = lazyVscodeLanguage === 'vi' || lazyVscodeLanguage.startsWith('vi-');
	return cachedIsVi;
}

// Keep a reference so the subscription is never garbage-collected.
void configListener;

// ---- Translation dictionaries ----

type Translations = Record<string, string>;

const vi: Translations = {
	'sidebar.advanced': 'Nâng cao',
	'sidebar.workaround': 'Khắc phục tạm lỗi tool_search của Copilot CLI',
	'sidebar.workaroundHint':
		'Tắt Search Tools cho các model DC AI đã chọn (mặc định tất cả). Có thể tốn thêm token. Tạo phiên mới sau khi đổi.',
	'toolSearch.title': 'Tắt Search Tools trong Copilot CLI cho các model đã chọn',
	'toolSearch.prompt':
		'Nhấn Enter để lưu vào cài đặt người dùng. Việc gửi sẵn danh sách công cụ có thể tốn thêm token.',
	'toolSearch.done': 'Đã lưu. Hãy tạo phiên Copilot CLI mới và chọn lại model DC AI.',
	'toolSearch.unsupported':
		'VS Code này chưa hỗ trợ tùy chỉnh từng model. Hãy bỏ chọn Search Tools trong Configure Tools và tạo phiên mới.',
	'toolSearch.invalid':
		'Không thể cập nhật an toàn. Hãy kiểm tra chat.agentHost.copilot.modelCapabilityOverrides trong cài đặt người dùng.',
	// Model fetch status
	'model.fetchSuccess': 'Đã tải thành công {0} mô hình từ DC AI.',
	'model.fetchEmpty': 'Endpoint DC AI không trả về mô hình nào.',
	'model.fetchFailed': 'Tải danh sách mô hình DC AI thất bại: {0}',

	// API Key
	'auth.apiKeyRequiredDetail': 'Vui lòng chạy lệnh DC AI: Thiết lập API Key để cấu hình.',
	'auth.prompt': 'Nhập API key hoặc token DC AI của bạn.',
	'auth.placeholder': 'Nhập API token',
	'auth.emptyValidation': 'API key không được để trống',
	'auth.saved': 'Đã lưu API key DC AI an toàn.',
	'auth.removed': 'Đã xóa API key DC AI.',
	'auth.notConfigured':
		'Chưa cấu hình API key DC AI. Chạy "DC AI: Thiết lập API Key" từ Command Palette.',

	// Thinking Effort — short labels for model picker dropdown
	'status.thinking': 'Mức độ suy luận (Thinking Effort)',
	'thinking.none': 'Tắt',
	'thinking.none.desc': 'Tắt suy luận để phản hồi nhanh hơn',
	'thinking.minimal': 'Tối thiểu',
	'thinking.minimal.desc': 'Suy luận tối thiểu, ưu tiên tốc độ',
	'thinking.low': 'Thấp',
	'thinking.low.desc': 'Suy luận nhẹ cho chỉnh sửa nhanh và nhiệm vụ đơn giản',
	'thinking.medium': 'Trung bình',
	'thinking.medium.desc': 'Suy luận mức trung bình (chuẩn OpenAI)',
	'thinking.high': 'Cao',
	'thinking.high.desc': 'Khuyên dùng cho hầu hết các nhiệm vụ',
	'thinking.xhigh': 'Rất cao',
	'thinking.xhigh.desc': 'Suy luận rất sâu cho tác vụ khó, chậm hơn',
	'thinking.max': 'Tối đa',
	'thinking.max.desc': 'Độ sâu suy luận tối đa cho các tác vụ agent phức tạp',

	// Sidebar UI
	'sidebar.title': 'Bảng Điều Khiển DC AI',
	'sidebar.service': 'Dịch vụ DC AI',
	'sidebar.endpointUrl': 'URL Endpoint',
	'sidebar.modelsAndSync': 'Mô hình & Đồng bộ',
	'sidebar.displayLanguage': 'Ngôn ngữ Hiển thị',
	'sidebar.diagnostics': 'Chẩn đoán',
	'sidebar.quickActions': 'Thao tác Nhanh',
	'sidebar.setKey': 'Thiết lập Key',
	'sidebar.clearKey': 'Xóa Key',
	'sidebar.testConn': 'Kiểm tra Kết nối',
	'sidebar.testing': 'Đang kiểm tra...',
	'sidebar.connected': 'Đã kết nối',
	'sidebar.failed': 'Thất bại',
	'sidebar.saveUrl': 'Lưu URL',
	'sidebar.resetUrl': 'Đặt lại',
	'sidebar.allowPrivateUrl': 'Cho phép địa chỉ gateway nội bộ / loopback',
	'sidebar.invalidUrl': 'URL Endpoint không hợp lệ: {0}',
	'sidebar.fetchModels': 'Tải / Cập nhật Models',
	'sidebar.cachedModels': 'Mô hình đã lưu',
	'sidebar.extLanguage': 'Ngôn ngữ Extension',
	'sidebar.langAuto': 'Tự động (Theo VS Code)',
	'sidebar.langVi': 'Tiếng Việt',
	'sidebar.langEn': 'English',
	'sidebar.debugMode': 'Chế độ Debug',
	'sidebar.priceTag': 'Giá',
	'sidebar.debugMinimal': 'Tối giản (Chỉ sử dụng token)',
	'sidebar.debugMetadata': 'Metadata (Log bảo mật)',
	'sidebar.debugVerbose': 'Chi tiết (Ghi dumps ra đĩa)',
	'sidebar.showLogs': 'Hiển thị Logs',
	'sidebar.openDumps': 'Mở Thư mục Dumps',
	'sidebar.configureVision': 'Cấu hình Vision Proxy',
	'sidebar.launchWalkthrough': 'Hướng dẫn Bắt đầu',
	'sidebar.openSettings': 'Mở Cài đặt Extension',
	'sidebar.statusActive': 'Đang hoạt động',
	'sidebar.statusNoKey': 'Chưa có API Key',
	'sidebar.statusChecking': 'Đang kiểm tra...',
	'sidebar.keyConfigured': 'Key: {0}',
	'sidebar.keyNotConfigured': 'Key: Chưa thiết lập',
	'sidebar.noModelsCached': 'Chưa có mô hình trong bộ nhớ đệm. Bấm Tải Models.',

	// Vision
	'vision.selectModelsTitle': 'Gán Vision Proxy cho Models',
	'vision.selectModelsPlaceholder':
		'Chọn các mô hình sử dụng Vision Proxy cho tệp đính kèm hình ảnh',
	'vision.selectModelsSaved': 'Đã gán Vision proxy cho {0} mô hình.',
	'vision.panel.field.enabledVisionModels': 'Các mô hình dùng Vision Proxy',
	'vision.panel.hint.enabledVisionModels': 'Chọn các mô hình điều hướng hình ảnh qua Vision Proxy.',
	'vision.panel.action.fetchModels': 'Tải / Cập nhật Models',

	// Vision Proxy
	'vision.proxyUsing': 'Vision proxy: {0}',
	'vision.notFound': 'Không tìm thấy mô hình vision "{0}"',
	'vision.unavailable': 'Không có mô hình vision khả dụng, bỏ qua hình ảnh.',
	'vision.proxyError': 'Lỗi Vision proxy:',
	'vision.action.configureProxy': 'Cấu hình Vision Proxy',
	'vision.panel.title': 'DC AI Vision Proxy',
	'vision.panel.description':
		'Chọn mô hình vision (từ mô hình VS Code/Copilot hoặc mô hình DC AI có hỗ trợ ảnh) để chuyển tệp hình ảnh thành văn bản mô tả trước khi DC AI nhận yêu cầu.',
	'vision.panel.option.visionModelAuto': 'Tự động (GitHub Copilot)',
	'vision.panel.field.visionModel': 'Mô hình Vision',
	'vision.panel.cost.tokenCost': 'Chi phí: {0} credits / 1 triệu tokens',
	'vision.panel.cost.longContextTokenCost': 'Ngữ cảnh dài: {0} credits / 1 triệu tokens',
	'vision.panel.cost.input': 'đầu vào {0}',
	'vision.panel.cost.cachedInput': 'đầu vào cached {0}',
	'vision.panel.cost.output': 'đầu ra {0}',
	'vision.panel.cost.pricing': 'Chi phí: {0}',
	'vision.panel.cost.category.low': 'chi phí thấp',
	'vision.panel.cost.category.medium': 'chi phí trung bình',
	'vision.panel.cost.category.high': 'chi phí cao',
	'vision.panel.cost.category.veryHigh': 'chi phí rất cao',
	'vision.panel.cost.category.named': 'chi phí {0}',
	'vision.panel.status.vscodeLmSelected': 'Đã chọn mô hình ngôn ngữ VS Code.',
	'vision.panel.status.vscodeLmSaved': 'Mô hình VS Code đang hoạt động.',
	'vision.panel.summary.noVSCodeVision.title': 'Hiện tại: Không có mô hình vision VS Code',
	'vision.panel.summary.noVSCodeVision.detail':
		'Vui lòng chọn một mô hình hỗ trợ đầu vào hình ảnh, hoặc kích hoạt một model DC AI có native vision.',
	'vision.panel.summary.vscodeLm.title': 'Hiện tại: Mô hình ngôn ngữ VS Code',
	'vision.panel.summary.vscodeLm.detail': '{0} · {1} · hỗ trợ đầu vào hình ảnh',
	'vision.panel.action.save': 'Lưu',
	'vision.panel.error.required': '{0} là bắt buộc',
	'vision.proxy.error.requestFailed': 'Yêu cầu Vision proxy thất bại ({0}).',
	'vision.proxy.error.emptyResponse': 'Vision proxy trả về phản hồi rỗng.',
	'vision.proxy.error.unknown': 'lỗi không xác định',

	// Request
	'request.toolsLimitExceeded':
		'DC AI hỗ trợ tối đa {0} hàm trong một yêu cầu `tools`, nhưng yêu cầu này chứa {1}. Sử dụng Configure Tools của VS Code để tắt các công cụ ít dùng.',
	'notice.visionProxyMissing':
		'$(warning) Vision Proxy không khả dụng. DC AI không thể xem hình ảnh. [Cấu hình Vision Proxy]({0})',
	'notice.visionUnsupportedModel':
		'$(warning) Mô hình này không hỗ trợ đầu vào hình ảnh. Hãy bật Vision Proxy để gửi tệp ảnh. [Cấu hình Vision Proxy]({0})',
	'notice.visionProxyFailure': '**$(warning) {0}**\\\n\\\n**{1} · {2}**',

	// Errors
	'error.http.400': '[{0}] Định dạng request body không hợp lệ. Vui lòng chỉnh sửa theo gợi ý lỗi.',
	'error.http.401': '[{0}] Xác thực thất bại do API key không đúng. Vui lòng kiểm tra lại API key.',
	'error.http.401.withCreateApiKeyLink':
		'[{0}] Xác thực thất bại do API key không đúng. Vui lòng kiểm tra API key hoặc [tạo API key mới]({1}).',
	'error.http.402': '[{0}] Tài khoản hết số dư. Vui lòng kiểm tra và nạp thêm tiền.',
	'error.http.422': '[{0}] Yêu cầu chứa tham số không hợp lệ.',
	'error.http.429': '[{0}] Gửi yêu cầu quá nhanh. Vui lòng điều chỉnh tốc độ gửi request.',
	'error.http.500': '[{0}] Máy chủ gặp sự cố nội bộ. Vui lòng thử lại sau giây lát.',
	'error.http.503': '[{0}] Máy chủ đang quá tải. Vui lòng thử lại sau.',
	'error.http.generic': '[{0}] Dịch vụ trả về phản hồi lỗi.',
	'error.action.setApiKey': 'Thiết lập API Key',
	'error.action.createApiKey': 'Tạo API Key',
	'error.action.viewUsage': 'Sử dụng',
	'error.action.checkDcAiStatus': 'Trạng thái DC AI',
	'error.action.viewDetails': 'Chi tiết lỗi',
	'error.network.dns': '[{0}] Truy vấn DNS thất bại. Kiểm tra kết nối mạng, firewall hoặc proxy.',
	'error.network.unreachable': '[{0}] Đích không thể kết nối hoặc từ chối kết nối.',
	'error.network.interrupted': '[{0}] Kết nối bị gián đoạn. Kiểm tra mạng hoặc thử lại sau.',
	'error.network.timeout': '[{0}] Kết nối quá thời gian. Thử lại sau.',
	'error.network.tls': '[{0}] Xác thực TLS/chứng chỉ thất bại.',
	'error.network.aborted': '[{0}] Yêu cầu đã bị hủy.',
	'error.network.protocol': '[{0}] Kết nối HTTP hoặc phân tích phản hồi thất bại.',
	'error.network.configuration': '[{0}] Cấu hình yêu cầu không hợp lệ.',
	'error.network.generic': '[{0}] Yêu cầu mạng thất bại. Kiểm tra kết nối mạng hoặc proxy.',
	'error.stream.invalid': 'Gateway trả về luồng dữ liệu trống hoặc không hợp lệ.',
	'error.stream.gateway': 'Gateway đã dừng phản hồi. {0}',
	'error.stream.invalidTool': 'Lệnh gọi công cụ bị thiếu hoặc sai dữ liệu. Hãy thử lại.',
	'error.stream.requiredTool': 'Copilot yêu cầu gọi công cụ nhưng không có lệnh gọi hợp lệ.',
	'error.stream.length': 'Phản hồi đã đạt giới hạn token. Hãy tăng giới hạn hoặc rút ngắn yêu cầu.',
	'error.unknown': 'Yêu cầu DC AI thất bại: {0}',

	// Extension
	'extension.activateFailed':
		'Kích hoạt DC AI thất bại. Chạy "DC AI: Hiển thị Logs" để biết chi tiết.',
	'extension.deactivateFailed': 'Lỗi khi chuẩn bị ngừng hoạt động provider',
	'extension.welcomeFailed': 'Lỗi khi hiển thị chào mừng',
	'extension.openRequestDumpsFolderFailed':
		'Lỗi mở thư mục request dumps. Chạy "DC AI: Hiển thị Logs" để biết chi tiết.',

	// Billing / Quota (dsh-dc-ai-api parity)
	'sidebar.billing': 'Hạn mức & Chi phí',
	'sidebar.billingHint': 'Hạn mức, số dư và chi phí từ DC AI Gateway',
	'sidebar.billingRefresh': 'Tải lại',
	'sidebar.billingLoading': 'Đang tải dữ liệu hạn mức...',
	'sidebar.billingNoKey': 'Thiết lập API Key để xem hạn mức và chi phí.',
	'sidebar.billingError': 'Chưa tải được dữ liệu hạn mức',
	'sidebar.billingMissingData': 'Gateway không cung cấp dữ liệu',
	'sidebar.billingWindow': 'Chu kỳ hiện tại',
	'sidebar.billingDaily': 'Hạn mức hôm nay',
	'sidebar.billingBalance': 'Số dư khả dụng',
	'sidebar.billingUsed': 'Đã dùng',
	'sidebar.billingLimit': 'Giới hạn',
	'sidebar.billingRemaining': 'Còn lại',
	'sidebar.billingRequests': 'Yêu cầu',
	'sidebar.billingTokens': 'Token',
	'sidebar.billingResetIn': 'Reset sau {0}',
	'sidebar.billingUsageRate': 'Tỉ lệ dùng',
	'sidebar.billingPlan': 'Gói',
	'sidebar.billingHardLimit': 'Giới hạn cứng',
	'sidebar.billingSoftLimit': 'Giới hạn mềm',
	'sidebar.billingRecent': 'Hoạt động các chu kỳ gần đây',
	'sidebar.billingWindowCol': 'Chu kỳ',
	'sidebar.billingCostCol': 'Chi phí (USD)',
	'sidebar.billingCurrent': 'Hiện tại',
	'sidebar.billingUpdated': 'Cập nhật lúc {0}',

	// Updates
	'sidebar.updates': 'Cập nhật',
	'sidebar.checkUpdates': 'Kiểm tra Cập nhật',
	'sidebar.checkingUpdates': 'Đang kiểm tra...',
	'sidebar.updateUpToDate': 'Đang dùng bản mới nhất ({0}).',
	'sidebar.updateAvailable': 'Có bản mới: {0} → {1}',
	'sidebar.updateFailed': 'Kiểm tra thất bại: {0}',
	'sidebar.openRelease': 'Xem Release',
	'sidebar.downloadVsix': 'Tải VSIX',
	'update.availableMessage': 'Đã có bản DC AI mới {1} (đang dùng {0}).',
	'update.upToDateMessage': 'DC AI cho Copilot Chat đang ở phiên bản mới nhất ({0}).',
	'update.checkFailedMessage': 'Không thể kiểm tra cập nhật DC AI: {0}',
	'update.openRelease': 'Mở trang Release',
	'update.downloadVsix': 'Tải file VSIX',
};

const en: Translations = {
	'sidebar.advanced': 'Advanced',
	'sidebar.workaround': 'Copilot CLI tool_search workaround',
	'sidebar.workaroundHint':
		'Disables Search Tools for selected DC AI models (all by default). May use more tokens. Start a new session after changing this.',
	'toolSearch.title': 'Disable Search Tools in Copilot CLI for the selected models',
	'toolSearch.prompt':
		'Press Enter to save to User Settings. Sending tool definitions up front may use more tokens.',
	'toolSearch.done': 'Saved. Start a new Copilot CLI session and reselect your DC AI model.',
	'toolSearch.unsupported':
		'This VS Code version lacks per-model overrides. Uncheck Search Tools in Configure Tools and start a new session.',
	'toolSearch.invalid':
		'Cannot safely merge these settings. Check chat.agentHost.copilot.modelCapabilityOverrides in User Settings.',
	// Model fetch status
	'model.fetchSuccess': 'Fetched {0} models successfully from DC AI.',
	'model.fetchEmpty': 'DC AI endpoint returned no models.',
	'model.fetchFailed': 'Failed to fetch DC AI models: {0}',

	// API Key
	'auth.apiKeyRequiredDetail': 'Please run DC AI: Set API Key to configure.',
	'auth.prompt': 'Enter your DC AI API key or token.',
	'auth.placeholder': 'Enter API token',
	'auth.emptyValidation': 'API key cannot be empty',
	'auth.saved': 'DC AI API key saved.',
	'auth.removed': 'DC AI API key removed.',
	'auth.notConfigured':
		'DC AI API key not configured. Run "DC AI: Set API Key" from the Command Palette.',

	// Thinking Effort
	'status.thinking': 'Thinking Effort',
	'thinking.none': 'None',
	'thinking.none.desc': 'Disable thinking for faster responses',
	'thinking.minimal': 'Minimal',
	'thinking.minimal.desc': 'Minimal reasoning for the lowest latency',
	'thinking.low': 'Low',
	'thinking.low.desc': 'Light reasoning for quick edits and simple tasks',
	'thinking.medium': 'Medium',
	'thinking.medium.desc': 'Medium reasoning depth for balanced tasks',
	'thinking.high': 'High',
	'thinking.high.desc': 'Recommended for most tasks',
	'thinking.xhigh': 'Extra high',
	'thinking.xhigh.desc': 'Deeper reasoning for hard tasks, with higher latency',
	'thinking.max': 'Max',
	'thinking.max.desc': 'Maximum reasoning depth for complex agent tasks',

	// Sidebar UI
	'sidebar.title': 'DC AI Control Panel',
	'sidebar.service': 'DC AI Service',
	'sidebar.endpointUrl': 'Endpoint URL',
	'sidebar.modelsAndSync': 'Models & Sync',
	'sidebar.displayLanguage': 'Display Language',
	'sidebar.diagnostics': 'Diagnostics',
	'sidebar.quickActions': 'Quick Actions',
	'sidebar.setKey': 'Set Key',
	'sidebar.clearKey': 'Clear',
	'sidebar.testConn': 'Test Connection',
	'sidebar.testing': 'Testing...',
	'sidebar.connected': 'Connected',
	'sidebar.failed': 'Failed',
	'sidebar.saveUrl': 'Save URL',
	'sidebar.resetUrl': 'Reset',
	'sidebar.allowPrivateUrl': 'Allow private / loopback gateway address',
	'sidebar.invalidUrl': 'Invalid Endpoint URL: {0}',
	'sidebar.fetchModels': 'Fetch / Refresh Models',
	'sidebar.cachedModels': 'Cached Models',
	'sidebar.extLanguage': 'Extension Language',
	'sidebar.langAuto': 'Auto (Follow VS Code)',
	'sidebar.langVi': 'Tiếng Việt (Vietnamese)',
	'sidebar.langEn': 'English',
	'sidebar.debugMode': 'Debug Mode',
	'sidebar.priceTag': 'Cost',
	'sidebar.debugMinimal': 'Minimal (Token usage only)',
	'sidebar.debugMetadata': 'Metadata (Privacy-safe log)',
	'sidebar.debugVerbose': 'Verbose (Write dumps to disk)',
	'sidebar.showLogs': 'Show Logs',
	'sidebar.openDumps': 'Open Dumps',
	'sidebar.configureVision': 'Configure Vision Proxy',
	'sidebar.launchWalkthrough': 'Launch Getting Started',
	'sidebar.openSettings': 'Open Extension Settings',
	'sidebar.statusActive': 'Active',
	'sidebar.statusNoKey': 'No API Key',
	'sidebar.statusChecking': 'Checking...',
	'sidebar.keyConfigured': 'Key: {0}',
	'sidebar.keyNotConfigured': 'Key: Not configured',
	'sidebar.noModelsCached': 'No models cached. Click Fetch Models.',

	// Vision
	'vision.selectModelsTitle': 'Assign Vision Proxy to Models',
	'vision.selectModelsPlaceholder':
		'Select models that will use Vision Proxy for image attachments',
	'vision.selectModelsSaved': 'Vision proxy assigned to {0} models.',
	'vision.panel.field.enabledVisionModels': 'Models using Vision Proxy',
	'vision.panel.hint.enabledVisionModels':
		'Select models that route image attachments through Vision Proxy.',
	'vision.panel.action.fetchModels': 'Fetch / Refresh Models',

	// Vision
	// NOTE: vision.unableToDescribe has been moved to consts.ts as
	// IMAGE_DESCRIPTION_UNAVAILABLE — it is prompt content, not UI text.
	'vision.proxyUsing': 'Vision proxy: {0}',
	'vision.notFound': 'Vision model "{0}" not found',
	'vision.unavailable': 'No vision models available, image(s) ignored',
	'vision.proxyError': 'Vision proxy error:',
	'vision.action.configureProxy': 'Configure Vision Proxy',
	'vision.panel.title': 'DC AI Vision Proxy',
	'vision.panel.description':
		'Choose a vision-capable model (from VS Code/Copilot models or a DC AI model with image input) to turn image attachments into text before DC AI receives the request.',
	'vision.panel.option.visionModelAuto': 'Auto (GitHub Copilot)',
	'vision.panel.badge.noVision': 'No Vision',
	'vision.panel.field.visionModel': 'Vision model',
	'vision.panel.cost.tokenCost': 'Cost: {0} credits / 1M tokens',
	'vision.panel.cost.longContextTokenCost': 'Long context: {0} credits / 1M tokens',
	'vision.panel.cost.input': 'input {0}',
	'vision.panel.cost.cachedInput': 'cached input {0}',
	'vision.panel.cost.output': 'output {0}',
	'vision.panel.cost.pricing': 'Cost: {0}',
	'vision.panel.cost.category.low': 'low cost',
	'vision.panel.cost.category.medium': 'medium cost',
	'vision.panel.cost.category.high': 'high cost',
	'vision.panel.cost.category.veryHigh': 'very high cost',
	'vision.panel.cost.category.named': '{0} cost',
	'vision.panel.status.vscodeLmSelected': 'VS Code language model is selected.',
	'vision.panel.status.vscodeLmSaved': 'VS Code language model is now active.',
	'vision.panel.summary.noVSCodeVision.title': 'Current: no VS Code vision model',
	'vision.panel.summary.noVSCodeVision.detail':
		'Choose a model with image input support, or enable a DC AI model with native vision.',
	'vision.panel.summary.vscodeLm.title': 'Current: VS Code language model',
	'vision.panel.summary.vscodeLm.detail': '{0} · {1} · image input supported',
	'vision.panel.action.save': 'Save',
	'vision.panel.error.required': '{0} is required',
	'vision.proxy.error.requestFailed': 'Vision proxy request failed ({0}).',
	'vision.proxy.error.emptyResponse': 'Vision proxy returned an empty response.',
	'vision.proxy.error.unknown': 'unknown',

	// Request
	'request.toolsLimitExceeded':
		'DC AI supports at most {0} functions in a single `tools` request, but this request contains {1}. Use VS Code Configure Tools to disable tools you rarely use.',
	'notice.visionProxyMissing':
		'$(warning) Vision Proxy is unavailable. DC AI cannot see images. [Configure Vision Proxy]({0})',
	'notice.visionUnsupportedModel':
		'$(warning) This model does not support image input. Enable Vision Proxy to send image attachments. [Configure Vision Proxy]({0})',
	'notice.visionProxyFailure': '**$(warning) {0}**\\\n\\\n**{1} · {2}**',

	// Errors
	'error.http.400':
		'[{0}] Invalid request body format. Please modify your request body according to the hints in the error message.',
	'error.http.401':
		"[{0}] Authentication fails due to the wrong API key. Please check your API key. If you don't have one, please create an API key first.",
	'error.http.401.withCreateApiKeyLink':
		"[{0}] Authentication fails due to the wrong API key. Please check your API key. If you don't have one, please [create an API key]({1}) first.",
	'error.http.402':
		"[{0}] You have run out of balance. Please check your account's balance, and go to the Top up page to add funds.",
	'error.http.422':
		'[{0}] Your request contains invalid parameters. Please modify your request parameters according to the hints in the error message.',
	'error.http.429':
		'[{0}] You are sending requests too quickly. Please pace your requests reasonably.',
	'error.http.500':
		'[{0}] Our server encounters an issue. Please retry your request after a brief wait.',
	'error.http.503':
		'[{0}] The server is overloaded due to high traffic. Please retry your request after a brief wait.',
	'error.http.generic': '[{0}] The service returned an error response.',
	'error.action.setApiKey': 'Set API Key',
	'error.action.createApiKey': 'Create API Key',
	'error.action.viewUsage': 'Usage',
	'error.action.checkDcAiStatus': 'DC AI Status',
	'error.action.viewDetails': 'Error Details',
	'error.network.dns':
		'[{0}] DNS lookup failed. Check your network connection, firewall, or proxy settings, and your custom baseUrl.',
	'error.network.unreachable':
		'[{0}] The target is unreachable or refused the connection. Check your custom baseUrl, proxy service, network connection, or firewall settings.',
	'error.network.interrupted':
		'[{0}] The connection was interrupted. Check your network connection, firewall, or proxy settings, or try again later.',
	'error.network.timeout':
		'[{0}] Connection timed out. Try again later, or check your network connection, firewall, or proxy settings.',
	'error.network.tls':
		'[{0}] TLS/certificate verification failed. Check your proxy settings, certificate configuration, or custom baseUrl.',
	'error.network.aborted':
		'[{0}] The request was aborted. If you did not cancel it, check your network connection or proxy settings, or try again later.',
	'error.network.protocol':
		'[{0}] The HTTP connection or response parsing failed. Check your proxy settings, custom baseUrl, or service response.',
	'error.network.configuration':
		'[{0}] The request configuration is invalid. Check your custom baseUrl or extension settings.',
	'error.network.generic':
		'[{0}] Network request failed. Check your network connection, firewall, or proxy settings, and your custom baseUrl.',
	'error.stream.invalid': 'The gateway returned an empty or malformed stream.',
	'error.stream.gateway': 'The gateway stopped the response. {0}',
	'error.stream.invalidTool': 'Incomplete or malformed tool call. Please retry.',
	'error.stream.requiredTool': 'Copilot required a tool call but no valid call was available.',
	'error.stream.length':
		'The response reached the token limit. Increase the limit or shorten the request.',
	'error.unknown': 'DC AI request failed: {0}',

	// Extension
	'extension.activateFailed': 'DC AI failed to activate. Run "DC AI: Show Logs" for details.',
	'extension.deactivateFailed': 'Failed to prepare DC AI provider for deactivate',
	'extension.welcomeFailed': 'Failed to show DC AI welcome prompt',
	'extension.openRequestDumpsFolderFailed':
		'Failed to open request dumps folder. Run "DC AI: Show Logs" for details.',

	// Billing / Quota (dsh-dc-ai-api parity)
	'sidebar.billing': 'Quota & Billing',
	'sidebar.billingHint': 'Quota, balance and cost from the DC AI Gateway',
	'sidebar.billingRefresh': 'Refresh',
	'sidebar.billingLoading': 'Loading quota data...',
	'sidebar.billingNoKey': 'Set an API key to view quota and billing data.',
	'sidebar.billingError': 'Quota data unavailable',
	'sidebar.billingMissingData': 'Not reported by the gateway',
	'sidebar.billingWindow': 'Current window',
	'sidebar.billingDaily': 'Daily quota',
	'sidebar.billingBalance': 'Spendable balance',
	'sidebar.billingUsed': 'Used',
	'sidebar.billingLimit': 'Limit',
	'sidebar.billingRemaining': 'Remaining',
	'sidebar.billingRequests': 'Requests',
	'sidebar.billingTokens': 'Tokens',
	'sidebar.billingResetIn': 'Resets in {0}',
	'sidebar.billingUsageRate': 'Usage rate',
	'sidebar.billingPlan': 'Plan',
	'sidebar.billingHardLimit': 'Hard limit',
	'sidebar.billingSoftLimit': 'Soft limit',
	'sidebar.billingRecent': 'Recent window activity',
	'sidebar.billingWindowCol': 'Window',
	'sidebar.billingCostCol': 'Cost (USD)',
	'sidebar.billingCurrent': 'Current',
	'sidebar.billingUpdated': 'Updated at {0}',

	// Updates
	'sidebar.updates': 'Updates',
	'sidebar.checkUpdates': 'Check for Updates',
	'sidebar.checkingUpdates': 'Checking...',
	'sidebar.updateUpToDate': 'Up to date ({0}).',
	'sidebar.updateAvailable': 'Update available: {0} → {1}',
	'sidebar.updateFailed': 'Check failed: {0}',
	'sidebar.openRelease': 'Open Release',
	'sidebar.downloadVsix': 'Download VSIX',
	'update.availableMessage': 'DC AI update available: {1} (current {0}).',
	'update.upToDateMessage': 'DC AI for Copilot Chat is up to date ({0}).',
	'update.checkFailedMessage': 'Failed to check for DC AI updates: {0}',
	'update.openRelease': 'Open Release',
	'update.downloadVsix': 'Download VSIX',
};

/**
 * Resolve a translation key for the current VS Code display language.
 * Supports positional placeholders {0}, {1}, ...
 */
export function t(key: string, ...args: (string | number)[]): string {
	const dict = isVi() ? vi : en;
	let text = dict[key];
	if (text === undefined) {
		// Fall back to English when a key is missing from the active locale.
		text = en[key];
	}
	if (text === undefined) {
		return key;
	}
	// Replace all occurrences of each positional placeholder.
	for (let i = 0; i < args.length; i++) {
		text = text.replaceAll(`{${i}}`, String(args[i]));
	}
	return text;
}
