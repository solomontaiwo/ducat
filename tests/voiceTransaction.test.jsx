import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import TransactionForm from "../src/components/Transaction/TransactionForm.jsx";
import TransactionModal from "../src/components/Transaction/TransactionModal.jsx";
import { VoiceLanguageSheet } from "../src/components/Profile/LanguageSheet.jsx";
import { parseVoiceTransaction, sanitizeVoiceDraft } from "../src/utils/voiceTransaction.js";
import { getVoiceSupport, resolveSpeechLocale, startVoiceSession } from "../src/platform/voiceInput.js";

const nativePlugin = vi.hoisted(() => ({
  isSupported: vi.fn(async () => ({ supported: false, foundationModels: false })),
  listen: vi.fn(),
  stop: vi.fn(async () => {}),
  cancel: vi.fn(async () => {}),
  addListener: vi.fn(),
}));

const mocks = vi.hoisted(() => ({
  notification: { success: vi.fn(), error: vi.fn(), info: vi.fn() },
  history: [],
  preferences: {},
  savePreferences: vi.fn(async () => true),
  language: "it",
  t: (key) => key,
}));

vi.mock("@capacitor/core", async (importOriginal) => {
  const actual = await importOriginal();
  return {
    ...actual,
    registerPlugin: (name) => (name === "VoiceInput" ? nativePlugin : actual.registerPlugin(name)),
  };
});

vi.mock("../src/utils/notificationUtils.jsx", () => ({ useNotification: () => mocks.notification }));
vi.mock("react-i18next", () => ({ useTranslation: () => ({ t: mocks.t, i18n: { language: mocks.language } }) }));
vi.mock("../src/context/PlanningProvider.jsx", () => ({
  usePlanning: () => ({ preferences: mocks.preferences, ready: true, savePreferences: mocks.savePreferences }),
}));
vi.mock("../src/context/UnifiedTransactionProvider.jsx", () => ({
  useUnifiedTransactions: () => ({ transactions: mocks.history }),
  useTransactionActions: () => ({ addTransaction: vi.fn(async () => true), updateTransaction: vi.fn(async () => true) }),
}));

const IT_EXPENSE_CATEGORIES = [
  { value: "supermercato", label: "Supermercato" },
  { value: "alimentazione", label: "Alimentazione" },
  { value: "trasporti", label: "Trasporti" },
  { value: "viaggi", label: "Viaggi" },
  { value: "intrattenimento", label: "Intrattenimento" },
  { value: "altro", label: "Altro" },
];

const EN_EXPENSE_CATEGORIES = [
  { value: "supermercato", label: "Groceries" },
  { value: "alimentazione", label: "Dining" },
  { value: "trasporti", label: "Transport" },
  { value: "altro", label: "Other" },
];

const IT_INCOME_CATEGORIES = [
  { value: "stipendio", label: "Stipendio" },
  { value: "freelance", label: "Freelance" },
  { value: "rimborso", label: "Rimborso" },
  { value: "altro", label: "Altro" },
];

afterEach(() => {
  cleanup();
  mocks.history = [];
  mocks.preferences = {};
  mocks.language = "it";
  vi.clearAllMocks();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
});

describe("parseVoiceTransaction", () => {
  const today = "2026-12-13"; // Sunday

  it("extracts spoken Italian amounts, relative dates and cleans merchant names", () => {
    expect(parseVoiceTransaction("Ho speso dodici euro e cinquanta da Esselunga ieri", {
      today,
      expenseCategories: IT_EXPENSE_CATEGORIES,
      incomeCategories: IT_INCOME_CATEGORIES,
    })).toEqual({
      type: "expense",
      amount: "12.5",
      date: "2026-12-12",
      description: "Esselunga",
    });

    expect(parseVoiceTransaction("un euro e mezzo per un caffè stamattina", { today })).toEqual({
      amount: "1.5",
      date: "2026-12-13",
      description: "Caffè",
      type: "expense",
    });

    expect(parseVoiceTransaction("80 centesimi parcheggio l'altro ieri", { today })).toEqual({
      amount: "0.8",
      date: "2026-12-11",
      description: "Parcheggio",
      type: "expense",
    });
  });

  it("recognizes income movements from verbs or income keywords", () => {
    expect(parseVoiceTransaction("Ricevuto 1.450 euro di stipendio", {
      today,
      expenseCategories: IT_EXPENSE_CATEGORIES,
      incomeCategories: IT_INCOME_CATEGORIES,
    })).toEqual({
      type: "income",
      amount: "1450",
      description: "Stipendio",
      category: "stipendio",
    });

    expect(parseVoiceTransaction("Fattura consulenza millecinquecento euro", {
      today,
      expenseCategories: IT_EXPENSE_CATEGORIES,
      incomeCategories: IT_INCOME_CATEGORIES,
    })).toEqual({
      type: "income",
      amount: "1500",
      description: "Fattura consulenza",
    });
  });

  it("parses calendar dates and weekdays without confusing them with the amount", () => {
    expect(parseVoiceTransaction("Ho pagato 34,90 il 5 dicembre da Ikea", { today })).toEqual({
      type: "expense",
      amount: "34.9",
      date: "2026-12-05",
      description: "Ikea",
    });

    expect(parseVoiceTransaction("Spent twenty-five dollars and fifty cents on groceries on December 10", {
      today,
      expenseCategories: EN_EXPENSE_CATEGORIES,
    })).toEqual({
      type: "expense",
      amount: "25.5",
      date: "2026-12-10",
      description: "Groceries",
      category: "supermercato",
    });

    // Today is Sunday 2026-12-13 -> Friday is 2026-12-11
    expect(parseVoiceTransaction("18 euro pizza venerdì scorso", { today })).toEqual({
      type: "expense",
      amount: "18",
      date: "2026-12-11",
      description: "Pizza",
    });
  });

  it("honors an explicit category spoken by the user", () => {
    expect(parseVoiceTransaction("Ho speso 28 euro cena in albergo categoria viaggi", {
      today,
      expenseCategories: IT_EXPENSE_CATEGORIES,
    })).toEqual({
      type: "expense",
      amount: "28",
      description: "Cena in albergo",
      category: "viaggi",
      explicitCategory: true,
    });
  });
});

describe("sanitizeVoiceDraft (Apple FoundationModels integration)", () => {
  const today = "2026-12-13";

  it("normalizes Apple FoundationModels output and converts daysAgo", () => {
    const draft = sanitizeVoiceDraft(
      {
        type: "expense",
        amount: "19.90",
        description: "Taxi aeroporto",
        daysAgo: 1,
        category: "viaggi",
      },
      "19 euro e 90 taxi per l'aeroporto ieri",
      {
        today,
        expenseCategories: IT_EXPENSE_CATEGORIES,
        incomeCategories: IT_INCOME_CATEGORIES,
      }
    );
    expect(draft).toEqual({
      type: "expense",
      amount: "19.9",
      date: "2026-12-12",
      description: "Taxi aeroporto",
      category: "viaggi",
    });
  });

  it("drops future dates or invalid categories and backfills from the deterministic parser", () => {
    const draft = sanitizeVoiceDraft(
      {
        type: "expense",
        amount: "invalid",
        date: "2026-12-25",
        category: "nonexistent",
      },
      "Ho speso 14,20 da Esselunga ieri",
      {
        today,
        expenseCategories: IT_EXPENSE_CATEGORIES,
        incomeCategories: IT_INCOME_CATEGORIES,
      }
    );
    expect(draft).toEqual({
      type: "expense",
      amount: "14.2",
      date: "2026-12-12",
      description: "Esselunga",
    });
  });
});

describe("voiceInput platform adapter", () => {
  it("resolves BCP-47 locales and drives Web Speech API sessions", async () => {
    expect(resolveSpeechLocale("it")).toMatch(/^it-/i);

    let instance;
    class FakeSpeechRecognition {
      constructor() {
        instance = this;
      }
      start() {
        this.onstart?.();
      }
      stop() {
        this.onend?.();
      }
      abort() {
        this.onerror?.({ error: "aborted" });
      }
    }
    vi.stubGlobal("webkitSpeechRecognition", FakeSpeechRecognition);

    expect(await getVoiceSupport({ language: "it" })).toEqual({ web: true });

    const partials = [];
    const session = startVoiceSession({
      language: "it",
      today: "2026-12-13",
      preferNative: false,
      onPartial: (text) => partials.push(text),
    });

    instance.onresult({ results: [[{ transcript: "15 euro e 50 pizza ieri" }]] });
    expect(partials).toEqual(["15 euro e 50 pizza ieri"]);
    session.stop();

    await expect(session.result).resolves.toEqual({
      transcript: "15 euro e 50 pizza ieri",
      parser: "local",
      draft: expect.objectContaining({
        type: "expense",
        amount: "15.5",
        description: "Pizza",
      }),
    });
  });
});

describe("TransactionForm voice dictation UI", () => {
  it("hides the voice action when speech recognition is unavailable or when editing", () => {
    render(<TransactionForm onSubmit={vi.fn()} />);
    expect(screen.queryByRole("button", { name: "transactionModal.voice" })).not.toBeInTheDocument();

    class FakeSpeechRecognition {
      start() {}
      stop() {}
      abort() {}
    }
    vi.stubGlobal("SpeechRecognition", FakeSpeechRecognition);
    const existing = { id: "t1", type: "expense", amount: 10, description: "Bar", category: "alimentazione", date: new Date() };
    render(<TransactionForm transaction={existing} onSubmit={vi.fn()} />);
    expect(screen.queryByRole("button", { name: "transactionModal.voice" })).not.toBeInTheDocument();
  });

  it("streams live transcripts on Web, prefills the draft for review and supports cancellation", async () => {
    let activeRecognition;
    class FakeSpeechRecognition {
      constructor() {
        activeRecognition = this;
      }
      start() {
        this.onstart?.();
      }
      stop() {
        this.onend?.();
      }
      abort() {
        this.onerror?.({ error: "aborted" });
      }
    }
    vi.stubGlobal("SpeechRecognition", FakeSpeechRecognition);

    const onSubmit = vi.fn(async () => true);
    render(<TransactionForm onSubmit={onSubmit} />);

    const voiceBtn = screen.getByRole("button", { name: "transactionModal.voice" });
    fireEvent.click(voiceBtn);

    await waitFor(() => expect(screen.getByTestId("voice-transcript")).toBeInTheDocument());
    act(() => {
      activeRecognition.onresult({ results: [[{ transcript: "Ricevuto 1200 euro stipendio" }]] });
    });
    expect(screen.getByTestId("voice-transcript")).toHaveTextContent("Ricevuto 1200 euro stipendio");

    fireEvent.click(screen.getByRole("button", { name: "transactionModal.voiceDone" }));

    await waitFor(() => expect(screen.getByLabelText("transactionModal.amount")).toHaveValue("1200"));
    expect(screen.getByLabelText("transactionModal.description")).toHaveValue("Stipendio");
    expect(screen.getByRole("radio", { name: "transactionModal.income" })).toHaveAttribute("aria-checked", "true");
    expect(mocks.notification.success).toHaveBeenCalledWith("transactionModal.voiceReview");
    expect(onSubmit).not.toHaveBeenCalled();

    // Start a second session and cancel: existing prefilled fields stay intact.
    fireEvent.click(screen.getByRole("button", { name: "transactionModal.voice" }));
    await waitFor(() => expect(screen.getByTestId("voice-transcript")).toBeInTheDocument());
    act(() => {
      activeRecognition.onresult({ results: [[{ transcript: "99 euro test" }]] });
    });
    fireEvent.click(screen.getByRole("button", { name: "transactionModal.cancel" }));
    await waitFor(() => expect(screen.queryByTestId("voice-transcript")).not.toBeInTheDocument());
    expect(screen.getByLabelText("transactionModal.amount")).toHaveValue("1200");
  });

  it("uses native iOS FoundationModels results while preserving user history overrides and reporting permission errors", async () => {
    vi.stubEnv("MODE", "mobile");
    mocks.history = [
      { id: "h1", type: "expense", description: "Bar Sport", category: "intrattenimento", amountMinor: 500, dateKey: "2026-12-01" },
      { id: "h2", type: "expense", description: "Bar Sport", category: "intrattenimento", amountMinor: 600, dateKey: "2026-12-02" },
    ];
    nativePlugin.isSupported.mockResolvedValue({ supported: true, foundationModels: true });
    nativePlugin.addListener.mockImplementation(async () => ({ remove: vi.fn() }));
    nativePlugin.listen.mockResolvedValueOnce({
      transcript: "15 euro al Bar Sport",
      parser: "foundationModels",
      parsed: {
        type: "expense",
        amount: "15.00",
        description: "Bar Sport",
        category: "alimentazione",
      },
    });

    render(<TransactionModal show onClose={() => {}} />);
    const voiceBtn = await screen.findByRole("button", { name: "transactionModal.voice" });
    fireEvent.click(voiceBtn);

    await waitFor(() => expect(screen.getByLabelText("transactionModal.amount")).toHaveValue("15"));
    expect(screen.getByLabelText("transactionModal.description")).toHaveValue("Bar Sport");
    // Personal history ("intrattenimento") beats the generic model guess ("alimentazione")
    expect(screen.getByRole("radio", { name: "categories.intrattenimento" })).toHaveAttribute("aria-checked", "true");

    // Permission denied error surfaces the dedicated hint
    nativePlugin.listen.mockRejectedValueOnce(Object.assign(new Error("Denied"), { code: "microphonePermission" }));
    fireEvent.click(screen.getByRole("button", { name: "transactionModal.voice" }));
    await waitFor(() => expect(mocks.notification.error).toHaveBeenCalledWith("transactionModal.voicePermission"));
  });

  it("uses the configured voiceLanguage override and lets the user switch dictation language mid-session", async () => {
    mocks.language = "en";
    mocks.preferences = { voiceLanguage: "it" };
    const startedInstances = [];
    class FakeSpeechRecognition {
      constructor() {
        startedInstances.push(this);
      }
      start() {
        this.onstart?.();
      }
      stop() {
        this.onend?.();
      }
      abort() {
        this.onerror?.({ error: "aborted" });
      }
    }
    vi.stubGlobal("SpeechRecognition", FakeSpeechRecognition);

    render(<TransactionForm onSubmit={vi.fn(async () => true)} />);
    fireEvent.click(screen.getByRole("button", { name: "transactionModal.voice" }));

    await waitFor(() => expect(startedInstances).toHaveLength(1));
    expect(startedInstances[0].lang).toMatch(/^it-/i);

    const picker = screen.getByTestId("voice-language-select");
    expect(picker).toHaveValue("it");

    // Switch dictation language to Spanish mid-session: restarts recognition & saves preference
    fireEvent.change(picker, { target: { value: "es" } });
    await waitFor(() => expect(startedInstances).toHaveLength(2));
    expect(startedInstances[1].lang).toMatch(/^es-/i);
    expect(mocks.savePreferences).toHaveBeenCalledWith({ voiceLanguage: "es" }, { silent: true });

    act(() => {
      startedInstances[1].onresult({ results: [[{ transcript: "20 euros taxi" }]] });
    });
    fireEvent.click(screen.getByRole("button", { name: "transactionModal.voiceDone" }));
    await waitFor(() => expect(screen.getByLabelText("transactionModal.amount")).toHaveValue("20"));
  });

  it("allows selecting a dedicated voice language or falling back to the app language in VoiceLanguageSheet", async () => {
    mocks.language = "en";
    mocks.preferences = { voiceLanguage: null };
    const onClose = vi.fn();

    render(<VoiceLanguageSheet open onClose={onClose} />);
    expect(screen.getByTestId("voice-language-auto")).toHaveAttribute("aria-checked", "true");

    fireEvent.click(screen.getByTestId("voice-language-it"));
    await waitFor(() => expect(mocks.savePreferences).toHaveBeenCalledWith({ voiceLanguage: "it" }));
    expect(onClose).toHaveBeenCalledTimes(1);
  });
});
