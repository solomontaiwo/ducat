import AppIntents
import SwiftUI
import WidgetKit

// Control Center, Lock Screen and Action button controls (iOS 18): one tap
// opens Ducat on the new expense or income form. They run the same intents as
// Siri and Shortcuts (QuickAddIntents.swift), which the system performs in the
// app, so nothing is recorded without the user checking it there.

@available(iOS 18.0, *)
struct AddExpenseControl: ControlWidget {
    static let kind = "com.ducatapp.ducat.widget.add-expense"

    var body: some ControlWidgetConfiguration {
        StaticControlConfiguration(kind: Self.kind) {
            ControlWidgetButton(action: AddExpenseIntent()) {
                Label(Copy.newExpense, systemImage: "minus.circle")
            }
        }
        .displayName("Nuova spesa")
        .description("Apre Ducat sul modulo di una nuova uscita.")
    }
}

@available(iOS 18.0, *)
struct AddIncomeControl: ControlWidget {
    static let kind = "com.ducatapp.ducat.widget.add-income"

    var body: some ControlWidgetConfiguration {
        StaticControlConfiguration(kind: Self.kind) {
            ControlWidgetButton(action: AddIncomeIntent()) {
                Label(Copy.newIncome, systemImage: "plus.circle")
            }
        }
        .displayName("Nuova entrata")
        .description("Apre Ducat sul modulo di una nuova entrata.")
    }
}
