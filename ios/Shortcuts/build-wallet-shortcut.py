"""Rebuild the signed iOS resource on macOS with Apple's Shortcuts CLI."""
import plistlib
import subprocess
import tempfile
from pathlib import Path


def wallet_field(name):
    return {
        "WFSerializationType": "WFTextTokenAttachment",
        "Value": {
            "Type": "ExtensionInput",
            "Aggrandizements": [
                {"Type": "WFCoercionVariableAggrandizement", "CoercionItemClass": "WFWalletTransactionContentItem"},
                {"Type": "WFPropertyVariableAggrandizement", "PropertyName": name},
            ],
        },
    }


def wallet_text(name):
    """Text parameters stay empty unless the variable is wrapped in a token string."""
    return {
        "WFSerializationType": "WFTextTokenString",
        "Value": {"string": "\ufffc", "attachmentsByRange": {"{0, 1}": wallet_field(name)["Value"]}},
    }


bundle = "com.ducatapp.ducat"
intent = "RecordWalletExpense"
workflow = {
    "WFWorkflowClientVersion": "4018.0.4",
    "WFWorkflowMinimumClientVersion": 900,
    "WFWorkflowMinimumClientVersionString": "900",
    "WFWorkflowIcon": {"WFWorkflowIconStartColor": 431817727, "WFWorkflowIconGlyphNumber": 61440},
    "WFWorkflowTypes": [],
    "WFQuickActionSurfaces": [],
    "WFWorkflowInputContentItemClasses": ["WFWalletTransactionContentItem"],
    "WFWorkflowOutputContentItemClasses": [],
    "WFWorkflowHasShortcutInputVariables": True,
    "WFWorkflowHasOutputFallback": False,
    "WFWorkflowImportQuestions": [],
    "WFWorkflowActions": [{
        "WFWorkflowActionIdentifier": f"{bundle}.{intent}",
        "WFWorkflowActionParameters": {
            "UUID": "9648A688-0F36-447C-A037-CFF04B733BC2",
            "AppIntentDescriptor": {
                "TeamIdentifier": "54QK22TR9J", "BundleIdentifier": bundle,
                "Name": "Ducat", "AppIntentIdentifier": intent,
            },
            "amount": wallet_field("Amount"),
            "merchant": wallet_text("Merchant"),
            "card": wallet_text("Card or Pass"),
        },
    }],
}

if __name__ == "__main__":
    target = Path(__file__).resolve().parent / "Ducat Apple Pay.shortcut"
    with tempfile.TemporaryDirectory() as folder:
        source = Path(folder) / target.name
        source.write_bytes(plistlib.dumps(workflow, fmt=plistlib.FMT_BINARY))
        signed = Path(folder) / "signed.shortcut"
        subprocess.run(["shortcuts", "sign", "--mode", "anyone", "--input", source, "--output", signed], check=True)
        target.write_bytes(signed.read_bytes())
