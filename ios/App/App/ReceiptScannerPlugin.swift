import AVFoundation
import Capacitor
import ImageIO
import PhotosUI
import UIKit
import UniformTypeIdentifiers
import Vision
import VisionKit

@objc(ReceiptScannerPlugin)
public class ReceiptScannerPlugin: CAPPlugin, CAPBridgedPlugin, VNDocumentCameraViewControllerDelegate, PHPickerViewControllerDelegate {
    public let identifier = "ReceiptScannerPlugin"
    public let jsName = "ReceiptScanner"
    public let pluginMethods: [CAPPluginMethod] = [
        CAPPluginMethod(name: "isSupported", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "scan", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "choosePhoto", returnType: CAPPluginReturnPromise),
    ]

    private var activeCall: CAPPluginCall?
    private var supportsPhotos: Bool { !ProcessInfo.processInfo.isiOSAppOnMac }
    private var supportsScanning: Bool {
        supportsPhotos && VNDocumentCameraViewController.isSupported
    }

    private var presenter: UIViewController? {
        guard let controller = bridge?.viewController, let window = controller.viewIfLoaded?.window,
              controller.presentedViewController == nil,
              window.rootViewController?.presentedViewController == nil else { return nil }
        return controller
    }

    @objc func isSupported(_ call: CAPPluginCall) {
        DispatchQueue.main.async {
            call.resolve(["supported": self.supportsScanning, "photos": self.supportsPhotos])
        }
    }

    @objc func scan(_ call: CAPPluginCall) {
        DispatchQueue.main.async {
            guard self.supportsScanning else {
                call.reject("Document scanner unavailable", "unavailable")
                return
            }
            guard self.activeCall == nil else {
                call.reject("A scan is already in progress", "busy")
                return
            }
            self.activeCall = call
            switch AVCaptureDevice.authorizationStatus(for: .video) {
            case .authorized:
                self.presentScanner()
            case .notDetermined:
                AVCaptureDevice.requestAccess(for: .video) { granted in
                    DispatchQueue.main.async {
                        if granted { self.presentScanner() }
                        else { self.finish(errorCode: "cameraPermission") }
                    }
                }
            case .denied, .restricted:
                self.finish(errorCode: "cameraPermission")
            @unknown default:
                self.finish(errorCode: "cameraPermission")
            }
        }
    }

    @objc func choosePhoto(_ call: CAPPluginCall) {
        DispatchQueue.main.async {
            guard self.activeCall == nil else {
                call.reject("A receipt is already being read", "busy")
                return
            }
            guard self.supportsPhotos, let presenter = self.presenter else {
                call.reject("Photos picker unavailable", "unavailable")
                return
            }
            self.activeCall = call
            var configuration = PHPickerConfiguration()
            configuration.filter = .images
            configuration.selectionLimit = 1
            configuration.preferredAssetRepresentationMode = .current
            let picker = PHPickerViewController(configuration: configuration)
            picker.modalPresentationStyle = .fullScreen
            picker.delegate = self
            presenter.present(picker, animated: true)
        }
    }

    private func presentScanner() {
        guard let presenter else {
            finish(errorCode: "unavailable")
            return
        }
        let scanner = VNDocumentCameraViewController()
        scanner.delegate = self
        scanner.modalPresentationStyle = .fullScreen
        presenter.present(scanner, animated: true)
    }

    public func picker(_ picker: PHPickerViewController, didFinishPicking results: [PHPickerResult]) {
        picker.dismiss(animated: true) {
            guard let item = results.first?.itemProvider else {
                self.finish()
                return
            }
            guard let imageType = item.registeredTypeIdentifiers.first(where: { UTType($0)?.conforms(to: .image) == true }) else {
                self.finish(errorCode: "scanFailed")
                return
            }
            item.loadFileRepresentation(forTypeIdentifier: imageType) { url, _ in
                // The picker owns this URL and removes it when the callback returns.
                let pages = url.flatMap { try? Self.recognizeSelectedPhoto($0) }
                DispatchQueue.main.async {
                    if let pages { self.finish(pages: [pages]) }
                    else { self.finish(errorCode: "scanFailed") }
                }
            }
        }
    }

    public func documentCameraViewControllerDidCancel(_ controller: VNDocumentCameraViewController) {
        controller.dismiss(animated: true) { self.finish() }
    }

    public func documentCameraViewController(_ controller: VNDocumentCameraViewController, didFailWithError error: Error) {
        controller.dismiss(animated: true) { self.finish(errorCode: "scanFailed") }
    }

    public func documentCameraViewController(_ controller: VNDocumentCameraViewController, didFinishWith scan: VNDocumentCameraScan) {
        let images = (0..<min(scan.pageCount, 3)).map { scan.imageOfPage(at: $0) }
        controller.dismiss(animated: true) {
            DispatchQueue.global(qos: .userInitiated).async {
                do {
                    let pages = try images.map(Self.recognize)
                    DispatchQueue.main.async { self.finish(pages: pages) }
                } catch {
                    DispatchQueue.main.async { self.finish(errorCode: "scanFailed") }
                }
            }
        }
    }

    private static func recognize(_ image: UIImage) throws -> [String] {
        guard let cgImage = image.cgImage else { return [] }
        return try recognize(cgImage, orientation: imageOrientation(image.imageOrientation))
    }

    private static func recognizeSelectedPhoto(_ url: URL) throws -> [String]? {
        guard let source = CGImageSourceCreateWithURL(url as CFURL, nil),
              let image = CGImageSourceCreateThumbnailAtIndex(source, 0, [
                kCGImageSourceCreateThumbnailFromImageAlways: true,
                kCGImageSourceCreateThumbnailWithTransform: true,
                kCGImageSourceThumbnailMaxPixelSize: 4096,
              ] as CFDictionary) else { return nil }
        return try recognize(image, orientation: .up)
    }

    private static func recognize(_ image: CGImage, orientation: CGImagePropertyOrientation) throws -> [String] {
        let request = VNRecognizeTextRequest()
        request.recognitionLevel = .accurate
        let supported = try request.supportedRecognitionLanguages()
        let appLanguages = ["it-IT", "en-US", "de-DE", "fr-FR", "es-ES", "pt-PT", "nl-NL", "pl-PL", "sv-SE", "ro-RO"]
        let preferred = Locale.preferredLanguages + appLanguages
        var seen = Set<String>()
        let languages = preferred.filter { supported.contains($0) && seen.insert($0).inserted }
        if !languages.isEmpty { request.recognitionLanguages = languages }
        request.usesLanguageCorrection = true
        try VNImageRequestHandler(cgImage: image, orientation: orientation).perform([request])
        return (request.results ?? []).prefix(300).compactMap { $0.topCandidates(1).first?.string }
    }

    private static func imageOrientation(_ orientation: UIImage.Orientation) -> CGImagePropertyOrientation {
        switch orientation {
        case .up: return .up
        case .down: return .down
        case .left: return .left
        case .right: return .right
        case .upMirrored: return .upMirrored
        case .downMirrored: return .downMirrored
        case .leftMirrored: return .leftMirrored
        case .rightMirrored: return .rightMirrored
        @unknown default: return .up
        }
    }

    private func finish(pages: [[String]]? = nil, errorCode: String? = nil) {
        guard let call = activeCall else { return }
        activeCall = nil
        if let errorCode {
            call.reject("Unable to scan document", errorCode)
        } else if let pages {
            call.resolve(["pages": pages])
        } else {
            call.resolve(["cancelled": true])
        }
    }
}
