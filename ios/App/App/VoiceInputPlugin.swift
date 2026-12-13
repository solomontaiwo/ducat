import AVFoundation
import Capacitor
import Foundation
import Speech
#if canImport(FoundationModels)
import FoundationModels

@available(iOS 26.0, *)
@Generable
private struct GeneratedVoiceTransaction {
    @Guide(description: "Movement type: 'expense' when spending, paying or buying; 'income' when receiving money, salary, freelance fee or refund. Null if not clear.")
    var type: String?

    @Guide(description: "Positive amount in major currency units with a dot decimal separator (e.g. '12.50' or '1450'), without currency symbols. Null if no amount was spoken.")
    var amount: String?

    @Guide(description: "Concise merchant name or movement description in the user's language (e.g. 'Esselunga', 'Pizza', 'Stipendio', 'Netflix'), stripping filler verbs, amounts, currencies and dates. Null if none.")
    var description: String?

    @Guide(description: "Exact YYYY-MM-DD calendar date only if a specific date was spoken, otherwise null.")
    var isoDate: String?

    @Guide(description: "Days before today when a relative date was spoken (0 for today, 1 for yesterday, 2 for two days ago, etc.), otherwise null.")
    var daysAgo: Int?

    @Guide(description: "Best matching category value from the allowed categories for the chosen type, or null if uncertain.")
    var category: String?
}
#endif

@objc(VoiceInputPlugin)
public class VoiceInputPlugin: CAPPlugin, CAPBridgedPlugin {
    public let identifier = "VoiceInputPlugin"
    public let jsName = "VoiceInput"
    public let pluginMethods: [CAPPluginMethod] = [
        CAPPluginMethod(name: "isSupported", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "listen", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "stop", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "cancel", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "parse", returnType: CAPPluginReturnPromise),
    ]

    private static let defaultLocales: [String: String] = [
        "it": "it-IT",
        "en": "en-US",
        "es": "es-ES",
        "fr": "fr-FR",
        "de": "de-DE",
        "pt": "pt-PT",
        "nl": "nl-NL",
        "pl": "pl-PL",
        "sv": "sv-SE",
        "ro": "ro-RO",
    ]

    private var activeCall: CAPPluginCall?
    private var audioEngine: AVAudioEngine?
    private var recognitionRequest: SFSpeechAudioBufferRecognitionRequest?
    private var recognitionTask: SFSpeechRecognitionTask?
    private var silenceTimer: Timer?
    private var maxDurationTimer: Timer?
    private var latestTranscript: String = ""
    private var isFinalizing = false

    deinit {
        silenceTimer?.invalidate()
        maxDurationTimer?.invalidate()
        recognitionTask?.cancel()
        if let engine = audioEngine, engine.isRunning {
            engine.inputNode.removeTap(onBus: 0)
            engine.stop()
        }
    }

    @objc func isSupported(_ call: CAPPluginCall) {
        DispatchQueue.main.async {
            let localeId = call.getString("locale")
            let recognizer = Self.resolveRecognizer(localeIdentifier: localeId)
            call.resolve([
                "supported": recognizer != nil,
                "foundationModels": Self.isFoundationModelsAvailable,
            ])
        }
    }

    @objc func listen(_ call: CAPPluginCall) {
        DispatchQueue.main.async {
            guard self.activeCall == nil else {
                call.reject("Voice input is already active", "busy")
                return
            }
            guard let recognizer = Self.resolveRecognizer(localeIdentifier: call.getString("locale")) else {
                call.reject("Speech recognizer unavailable", "unavailable")
                return
            }
            self.activeCall = call
            self.latestTranscript = ""
            self.isFinalizing = false

            self.ensureSpeechAuthorization { [weak self] speechGranted in
                guard let self else { return }
                guard speechGranted else {
                    self.finishError(code: "speechPermission", message: "Speech recognition permission denied")
                    return
                }
                self.ensureMicrophoneAuthorization { [weak self] micGranted in
                    guard let self else { return }
                    guard micGranted else {
                        self.finishError(code: "microphonePermission", message: "Microphone permission denied")
                        return
                    }
                    self.beginRecognition(with: recognizer, call: call)
                }
            }
        }
    }

    @objc func stop(_ call: CAPPluginCall) {
        DispatchQueue.main.async {
            if self.activeCall != nil && !self.isFinalizing {
                self.finalizeRecognition()
            }
            call.resolve()
        }
    }

    @objc func cancel(_ call: CAPPluginCall) {
        DispatchQueue.main.async {
            self.cancelActiveSession()
            call.resolve()
        }
    }

    @objc func parse(_ call: CAPPluginCall) {
        let transcript = (call.getString("transcript") ?? "").trimmingCharacters(in: .whitespacesAndNewlines)
        guard !transcript.isEmpty else {
            call.resolve(["transcript": ""])
            return
        }
        let context = ParseContext(from: call)
        Task {
            if let parsed = await Self.parseWithFoundationModels(transcript: transcript, context: context) {
                call.resolve(["transcript": transcript, "parsed": parsed, "parser": "foundationModels"])
            } else {
                call.resolve(["transcript": transcript, "parser": "fallback"])
            }
        }
    }

    private func beginRecognition(with recognizer: SFSpeechRecognizer, call: CAPPluginCall) {
        guard activeCall === call else { return }

        let session = AVAudioSession.sharedInstance()
        do {
            try session.setCategory(.record, mode: .measurement, options: .duckOthers)
            try session.setActive(true, options: .notifyOthersOnDeactivation)
        } catch {
            finishError(code: "unavailable", message: "Audio session could not start")
            return
        }

        let engine = AVAudioEngine()
        let inputNode = engine.inputNode
        let recordingFormat = inputNode.outputFormat(forBus: 0)
        guard recordingFormat.sampleRate > 0, recordingFormat.channelCount > 0 else {
            try? session.setActive(false, options: .notifyOthersOnDeactivation)
            finishError(code: "unavailable", message: "No audio input available")
            return
        }

        let request = SFSpeechAudioBufferRecognitionRequest()
        request.shouldReportPartialResults = true
        request.addsPunctuation = false
        if recognizer.supportsOnDeviceRecognition {
            request.requiresOnDeviceRecognition = true
        }

        inputNode.installTap(onBus: 0, bufferSize: 1024, format: recordingFormat) { [weak request] buffer, _ in
            request?.append(buffer)
        }

        engine.prepare()
        do {
            try engine.start()
        } catch {
            inputNode.removeTap(onBus: 0)
            try? session.setActive(false, options: .notifyOthersOnDeactivation)
            finishError(code: "unavailable", message: "Audio engine failed to start")
            return
        }

        self.audioEngine = engine
        self.recognitionRequest = request
        self.notifyListeners("state", data: ["status": "listening"])
        self.scheduleSilenceTimer(seconds: 8.0)
        self.maxDurationTimer = Timer.scheduledTimer(withTimeInterval: 30.0, repeats: false) { [weak self] _ in
            DispatchQueue.main.async {
                self?.finalizeRecognition()
            }
        }

        self.recognitionTask = recognizer.recognitionTask(with: request) { [weak self] result, error in
            DispatchQueue.main.async {
                guard let self, self.activeCall === call, !self.isFinalizing else { return }
                if let result {
                    let text = result.bestTranscription.formattedString.trimmingCharacters(in: .whitespacesAndNewlines)
                    if !text.isEmpty && text != self.latestTranscript {
                        self.latestTranscript = text
                        self.notifyListeners("partial", data: ["transcript": text])
                        self.scheduleSilenceTimer(seconds: 1.6)
                    }
                    if result.isFinal {
                        self.finalizeRecognition()
                        return
                    }
                }
                if error != nil {
                    if !self.latestTranscript.isEmpty {
                        self.finalizeRecognition()
                    } else {
                        self.finishSuccess(payload: ["transcript": ""])
                    }
                }
            }
        }
    }

    private func scheduleSilenceTimer(seconds: TimeInterval) {
        silenceTimer?.invalidate()
        silenceTimer = Timer.scheduledTimer(withTimeInterval: seconds, repeats: false) { [weak self] _ in
            DispatchQueue.main.async {
                self?.finalizeRecognition()
            }
        }
    }

    private func finalizeRecognition() {
        guard let call = activeCall, !isFinalizing else { return }
        isFinalizing = true
        teardownAudio(cancelTask: false)

        let transcript = latestTranscript.trimmingCharacters(in: .whitespacesAndNewlines)
        guard !transcript.isEmpty else {
            finishSuccess(payload: ["transcript": ""])
            return
        }

        let context = ParseContext(from: call)
        if Self.isFoundationModelsAvailable {
            notifyListeners("state", data: ["status": "processing", "transcript": transcript])
        }

        Task { [weak self] in
            let parsed = await Self.parseWithFoundationModels(transcript: transcript, context: context)
            await MainActor.run {
                guard let self, self.activeCall === call else { return }
                if let parsed {
                    self.finishSuccess(payload: [
                        "transcript": transcript,
                        "parsed": parsed,
                        "parser": "foundationModels",
                    ])
                } else {
                    self.finishSuccess(payload: [
                        "transcript": transcript,
                        "parser": "fallback",
                    ])
                }
            }
        }
    }

    private func cancelActiveSession() {
        guard let call = activeCall else { return }
        isFinalizing = true
        activeCall = nil
        latestTranscript = ""
        teardownAudio(cancelTask: true)
        call.resolve(["cancelled": true])
    }

    private func teardownAudio(cancelTask: Bool) {
        silenceTimer?.invalidate()
        silenceTimer = nil
        maxDurationTimer?.invalidate()
        maxDurationTimer = nil

        if let engine = audioEngine {
            if engine.isRunning {
                engine.stop()
            }
            engine.inputNode.removeTap(onBus: 0)
        }
        audioEngine = nil

        recognitionRequest?.endAudio()
        recognitionRequest = nil

        if cancelTask {
            recognitionTask?.cancel()
        } else {
            recognitionTask?.finish()
        }
        recognitionTask = nil

        try? AVAudioSession.sharedInstance().setActive(false, options: .notifyOthersOnDeactivation)
    }

    private func finishSuccess(payload: [String: Any]) {
        guard let call = activeCall else { return }
        activeCall = nil
        latestTranscript = ""
        isFinalizing = false
        teardownAudio(cancelTask: true)
        call.resolve(payload)
    }

    private func finishError(code: String, message: String) {
        guard let call = activeCall else { return }
        activeCall = nil
        latestTranscript = ""
        isFinalizing = false
        teardownAudio(cancelTask: true)
        call.reject(message, code)
    }

    private func ensureSpeechAuthorization(completion: @escaping (Bool) -> Void) {
        switch SFSpeechRecognizer.authorizationStatus() {
        case .authorized:
            completion(true)
        case .notDetermined:
            SFSpeechRecognizer.requestAuthorization { status in
                DispatchQueue.main.async {
                    completion(status == .authorized)
                }
            }
        case .denied, .restricted:
            completion(false)
        @unknown default:
            completion(false)
        }
    }

    private func ensureMicrophoneAuthorization(completion: @escaping (Bool) -> Void) {
        if #available(iOS 17.0, *) {
            switch AVAudioApplication.shared.recordPermission {
            case .granted:
                completion(true)
            case .undetermined:
                AVAudioApplication.requestRecordPermission { granted in
                    DispatchQueue.main.async {
                        completion(granted)
                    }
                }
            case .denied:
                completion(false)
            @unknown default:
                completion(false)
            }
        } else {
            let session = AVAudioSession.sharedInstance()
            switch session.recordPermission {
            case .granted:
                completion(true)
            case .undetermined:
                session.requestRecordPermission { granted in
                    DispatchQueue.main.async {
                        completion(granted)
                    }
                }
            case .denied:
                completion(false)
            @unknown default:
                completion(false)
            }
        }
    }

    private static func resolveRecognizer(localeIdentifier: String?) -> SFSpeechRecognizer? {
        let supported = SFSpeechRecognizer.supportedLocales()
        var candidates: [String] = []
        if let raw = localeIdentifier?.trimmingCharacters(in: .whitespacesAndNewlines), !raw.isEmpty {
            candidates.append(raw)
            let short = String(raw.prefix(2)).lowercased()
            for preferred in Locale.preferredLanguages where preferred.lowercased().hasPrefix(short) {
                candidates.append(preferred)
            }
            if let mapped = defaultLocales[short] {
                candidates.append(mapped)
            }
        }
        candidates.append(contentsOf: Locale.preferredLanguages)
        candidates.append("en-US")

        for candidate in candidates {
            let normalized = candidate.replacingOccurrences(of: "_", with: "-")
            let locale = Locale(identifier: normalized)
            if supported.contains(locale), let recognizer = SFSpeechRecognizer(locale: locale), recognizer.isAvailable {
                return recognizer
            }
            let prefix = String(normalized.prefix(2)).lowercased()
            if let match = supported.first(where: { $0.identifier.lowercased().hasPrefix(prefix) }),
               let recognizer = SFSpeechRecognizer(locale: match),
               recognizer.isAvailable {
                return recognizer
            }
        }
        if let fallback = SFSpeechRecognizer(), fallback.isAvailable {
            return fallback
        }
        return SFSpeechRecognizer()
    }

    private struct CategoryChoice: Sendable {
        let value: String
        let label: String
    }

    private struct ParseContext: Sendable {
        let today: String
        let locale: String
        let expenseCategories: [CategoryChoice]
        let incomeCategories: [CategoryChoice]

        init(from call: CAPPluginCall) {
            let formatter = DateFormatter()
            formatter.calendar = Calendar(identifier: .gregorian)
            formatter.locale = Locale(identifier: "en_US_POSIX")
            formatter.dateFormat = "yyyy-MM-dd"
            self.today = call.getString("today") ?? formatter.string(from: Date())
            self.locale = call.getString("locale") ?? (Locale.preferredLanguages.first ?? "en")
            self.expenseCategories = Self.readCategories(call.getArray("expenseCategories"))
            self.incomeCategories = Self.readCategories(call.getArray("incomeCategories"))
        }

        private static func readCategories(_ raw: JSArray?) -> [CategoryChoice] {
            guard let raw else { return [] }
            return raw.compactMap { element in
                if let dict = element as? JSObject, let value = dict["value"] as? String {
                    let label = (dict["label"] as? String) ?? value
                    return CategoryChoice(value: value, label: label)
                }
                if let value = element as? String {
                    return CategoryChoice(value: value, label: value)
                }
                return nil
            }
        }
    }

    private static var isFoundationModelsAvailable: Bool {
        #if canImport(FoundationModels)
        if #available(iOS 26.0, *) {
            return SystemLanguageModel.default.isAvailable
        }
        #endif
        return false
    }

    private static func parseWithFoundationModels(transcript: String, context: ParseContext) async -> [String: Any]? {
        #if canImport(FoundationModels)
        if #available(iOS 26.0, *) {
            guard SystemLanguageModel.default.isAvailable else { return nil }
            let expenseList = context.expenseCategories.map { "\($0.value) (\($0.label))" }.joined(separator: ", ")
            let incomeList = context.incomeCategories.map { "\($0.value) (\($0.label))" }.joined(separator: ", ")

            let instructions = """
            Extract a personal finance movement from the user's spoken sentence.
            Today's date is \(context.today). User language/locale: \(context.locale).
            Rules:
            - Set type to 'expense' for spending/payments/purchases, or 'income' for money received/salary/refunds.
            - Set amount as a plain positive number with dot decimals (e.g. '12.50'), never include currency symbols.
            - Keep description short and clean (merchant or subject only, such as 'Esselunga', 'Pizza', 'Stipendio'), without verbs, amounts, currencies or dates.
            - Only set daysAgo (0=today, 1=yesterday, etc.) or isoDate (YYYY-MM-DD, not after \(context.today)) when the user actually mentions when it happened; otherwise leave both null.
            - Pick category using ONLY the exact value slug before parentheses:
              Allowed expense categories: [\(expenseList)]
              Allowed income categories: [\(incomeList)]
            """

            do {
                let session = LanguageModelSession(instructions: instructions)
                let options = GenerationOptions(temperature: 0.0)
                let response = try await session.respond(
                    to: Prompt(transcript),
                    generating: GeneratedVoiceTransaction.self,
                    options: options
                )
                let generated = response.content
                var result: [String: Any] = [:]
                if let type = generated.type?.trimmingCharacters(in: .whitespacesAndNewlines).lowercased(),
                   type == "expense" || type == "income" {
                    result["type"] = type
                }
                if let amount = generated.amount?.trimmingCharacters(in: .whitespacesAndNewlines), !amount.isEmpty {
                    result["amount"] = amount
                }
                if let description = generated.description?.trimmingCharacters(in: .whitespacesAndNewlines), !description.isEmpty {
                    result["description"] = String(description.prefix(200))
                }
                if let isoDate = generated.isoDate?.trimmingCharacters(in: .whitespacesAndNewlines), !isoDate.isEmpty {
                    result["date"] = isoDate
                }
                if let daysAgo = generated.daysAgo, daysAgo >= 0, daysAgo <= 365 {
                    result["daysAgo"] = daysAgo
                }
                if let category = generated.category?.trimmingCharacters(in: .whitespacesAndNewlines), !category.isEmpty {
                    result["category"] = category
                }
                return result.isEmpty ? nil : result
            } catch {
                return nil
            }
        }
        #endif
        return nil
    }
}
