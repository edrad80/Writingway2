/**
 * App State Factory
 * Creates the initial state structure for the Alpine.js app
 * Organizes all reactive properties by feature/domain
 */

function createAppState() {
    return {
        // ========== Project State ==========
        currentProject: null,
        projects: [],
        selectedProjectId: null,

        // ========== UI Modal State ==========
        showRenameProjectModal: false,
        renameProjectName: '',
        showExportModal: false,
        exportFormat: 'zip', // 'zip', 'epub', 'html', 'txt'
        exportIncludeSceneTitles: true, // Include scene titles in export (not applicable to ZIP)
        showAISettings: false,
        showPromptsPanel: false,
        showPromptHistory: false,
        promptHistoryList: [],
        // The prompt the chapter draft would send for the open scene, part by part,
        // and how big it is. See src/modules/context-budget.js.
        showPromptPreview: false,
        promptPreview: null,
        promptPreviewCopied: false,
        showCodexPanel: false,
        showSpecialChars: false,
        showNewProjectModal: false,
        showNewSceneModal: false,
        showNewChapterModal: false,
        showRenameChapterModal: false,
        showRenameSceneModal: false,
        showSceneActionsModal: false,
        sceneActionsTarget: null,
        showChapterActionsModal: false,
        chapterActionsTarget: null,
        newChapterName: '',
        newProjectName: '',
        newSceneName: '',
        renameChapterId: null,
        renameChapterName: '',
        renameSceneId: null,
        renameSceneName: '',

        // ========== Projects Carousel View ==========
        showProjectsView: false,
        currentProjectCarouselIndex: 0,

        // ========== Responsive Layout ==========
        mobileSidebarOpen: false, // Off-canvas chapter/scene drawer on phone widths

        // ========== Writingway 1 Import ==========
        showW1ImportModal: false,
        w1ImportInProgress: false,

        // ========== Workshop Chat State ==========
        showWorkshopChat: false,
        showEmbeddedWorkshop: false,
        workshopSplitterPosition: 50, // percentage
        workshopSessions: [],
        currentWorkshopSessionIndex: 0,
        workshopInput: '',
        workshopIsGenerating: false,
        selectedWorkshopPromptId: null,
        workshopFidelityMode: 'balanced',
        showWorkshopContext: false,
        selectedWorkshopContext: [],
        useWorkshopContextPanel: false,
        // Workshop mention autocomplete state
        showWorkshopQuickSearch: false,
        workshopQuickSearchMatches: [],
        workshopQuickSearchSelectedIndex: 0,
        showWorkshopSceneSearch: false,
        workshopSceneSearchMatches: [],
        workshopSceneSearchSelectedIndex: 0,
        workshopCompendiumMap: {},
        workshopSceneMap: {},

        // ========== Update Checker State ==========
        showUpdateDialog: false,
        updateAvailable: null,
        checkingForUpdates: false,

        // ========== Export Reminder State ==========
        showExportReminder: false,
        exportReminderDismissed: false,

        // ========== TTS (Text-to-Speech) State ==========
        isReading: false,
        ttsVoiceName: '', // Selected voice name
        ttsSpeed: 1.0, // Speech rate (0.5 - 2.0)
        availableTTSVoices: [], // Populated on init

        // ========== Accessibility Settings ==========
        lightMode: false, // Light/dark theme toggle

        // ========== Markdown Preview State ==========
        showMarkdownPreview: false,

        // ========== App Initialization State ==========
        instanceKey: Object.freeze({}),
        appReady: false,
        initProgress: 0,
        runtimeInfo: {
            platform: '',
            arch: '',
            hasGGUFModels: false,
            ggufModels: [],
            hasLlamaServer: false,
            localAIAvailable: false,
            llamaInstallChoices: [],
            llamaSetupRecommended: false
        },
        showLlamaSetupWizard: false,
        isInstallingLlama: false,
        llamaInstallChoice: 'cpu',
        llamaInstallStatus: '',
        llamaInstallError: '',
        llamaInstallComplete: false,

        // ========== Scene Editing State ==========
        currentScene: null,
        chapters: [],
        scenes: [], // flattened scenes list for quick access
        currentChapter: null,

        // ========== Saving ==========
        // True for a moment after a draft writes a scene, so the prose that just
        // arrived on the page is what the eye lands on (src/motion.js).
        showGeneratedHighlight: false,
        isSaving: false,
        saveStatus: 'Saved',
        saveError: '',
        saveTimeout: null,
        // The editor toolbar's tools (special characters, prompt history, scene
        // options, context panel) stay behind one More actions button.
        showBeatMore: false,

        // ========== Scene Generation Options ==========
        showSceneOptions: false,
        showContextPanel: false,
        povCharacter: '',
        pov: '3rd person limited',
        tense: 'past',

        // ========== Scene Summary Panel ==========
        showSummaryPanel: false,
        summaryText: '',
        summaryTargetSceneId: null,
        summaryDraftSource: null,
        summaryTargetChapterId: null,
        selectedSummaryPromptId: null,
        showSummaryPromptList: false,
        // A chapter's outline: the sheet's columns, its beats and its scene titles
        chapterOutlineFields: {},
        chapterOutlineFieldNames: [],
        // The row of the project's outline the Chapter Options dialog is offering
        // to link the chapter to (src/modules/outline-manager.js).
        chapterOutlineChoice: '',
        // How the last link went, said in that dialog
        chapterOutlineStatus: '',
        // 'error' when that line is a failure rather than something that worked
        chapterOutlineStatusTone: '',
        chapterScenesBusy: false, // Generate scenes is planning the chapter's scenes
        // How the last scene plan went, shown under the chapter's scenes.
        scenePlanStatus: '',
        scenePlanTone: '',
        sceneStripStatus: '', // Result of the last save of a scene row above the editor
        // The chapter as one piece of prose, under its scenes: the box the writer
        // edits, the chapter the box was taken from, and the copy last saved. See
        // syncChapterText/onChapterTextInput/saveChapterText in src/app.js.
        chapterText: '',
        chapterTextSourceId: '',
        chapterTextSaved: '',
        chapterTextTimer: null,
        // Chapter draft: writing the chapter's prose from its scenes, one scene
        // at a time
        chapterDraftBusy: false,
        chapterDraftSceneId: '', // The scene being streamed right now
        chapterDraftStatus: '', // How the last draft went
        chapterDraftTone: '',
        // The room a chapter draft gives each scene, as a share of the length the
        // chapter's reminder divides between them: 1 is the share the outline asks
        // for, and more is for a chapter whose scenes keep stopping short of their
        // end. Kept for the browser, since it is how this writer drafts rather than
        // a fact about the story (see src/app.js and src/modules/chapter-draft.js).
        chapterSceneRoom: 1,
        // The facts a chapter has settled for good: the times, days, counts and
        // distances its prose has already given. They are read out of the prose as
        // a chapter is drafted, kept on the chapter, sent with every scene written
        // after them, and handed to the rewrite and the draft feedback. The panel
        // in the chapter workspace is where the writer reads and corrects them: a
        // model's reading of a passage is a proposal. See
        // src/modules/settled-facts.js.
        showSettledFacts: false,
        settledFactsDraft: '',
        settledFactsStatus: '',
        settledFactsTone: '',
        settledFactCount: 0, // How many the open chapter holds, for the button

        // ========== Scene Tags ==========
        sceneTags: '', // Comma-separated tags for current scene

        // ========== Search Fields ==========
        sceneSearchQuery: '', // Search filter for scenes in sidebar
        compendiumSearchQuery: '', // Search filter for compendium entries
        workshopSearchQuery: '', // Search filter for workshop chat messages
        workshopSessionSearchQuery: '', // Search/select for workshop sessions
        workshopSessionDropdownOpen: false, // Dropdown visibility state

        // ========== Context Panel (Persistent Generation Context) ==========
        contextPanel: {
            compendiumIds: [], // Array of compendium entry IDs
            chapters: {}, // { chapterId: 'full' | 'summary' | null }
            scenes: {}, // { sceneId: 'full' | 'summary' | null }
            tags: [], // Array of scene tag strings
            compendiumTags: [] // Array of compendium tag strings
        },

        // ========== Prompts / Codex State ==========
        prompts: [],
        promptCategories: ['prose', 'rewrite', 'summary', 'workshop'],
        promptCollapsed: {},
        currentPrompt: {},
        promptEditorContent: '', // User message content
        promptEditorSystemContent: '', // System message content
        newPromptTitle: '',
        selectedProsePromptId: '', // Selected prose prompt for generation (empty string = fallback)
        promptsPanelWidth: 700, // Default width in pixels, resizable
        // The app's own wording for each step, read in the Prompts panel: the panel
        // shows it in place of the editor while this is on, and says what was last
        // copied. See src/modules/app-prompts.js.
        showAppPrompts: false,
        appPromptsStatus: '',

        // ========== Story Details (braindump, synopsis, genre, style) ==========
        // Edited in the Compendium panel and sent with every prose and workshop
        // prompt. The saved copy lives on the project record as project.story.
        storyDetails: { braindump: '', synopsis: '', genre: '', style: '', styleExamples: '', bannedWords: '' },
        storyDetailsProjectId: '', // The project storyDetails was loaded from
        storySaveStatus: '', // Result of the last story details save
        // Story bible generation: which step is running, and how it went
        storyBibleBusy: false,
        storyBibleStep: '',
        storyBibleStatus: '',
        storyBibleTone: '',

        // ========== Compendium State ==========
        compendiumCategories: ['characters', 'places', 'items', 'lore', 'synopsis'],
        // The panel is split in two halves, one Main Menu entry each: characters
        // and synopsis on one side, worldbuilding (places, items, lore) on the
        // other. Each half opens as a page of its own, with its own address.
        codexPanelMode: 'story',
        codexPanelLabel: 'Story Bible',
        codexPanelWhat: 'The notes every prompt carries: the braindump, the synopsis, the genre and the style.',
        // The outline page: the project's outline rows, each as its own editable
        // text (src/modules/outline-manager.js).
        outlineDrafts: {},
        outlinePanelStatus: '',
        outlinePanelTone: '',
        outlinePanelBusy: '', // The row being saved, or '' when nothing is
        codexPagePushed: false, // True while the app is the one that put the page in the address
        codexPanelCategories: ['synopsis'],
        compendiumCounts: {},
        openCompCategories: [], // Array of open category names (supports multiple)
        compendiumLists: {}, // Object mapping category -> entries array
        currentCompEntry: null,
        compendiumSaveStatus: '',
        newCompTag: '',
        compendiumFieldNames: [], // Sheet columns shown in the entry editor
        compendiumCsvNotice: '', // Result of the last CSV import or export
        compendiumCsvNoticeTone: 'info',
        outlineNotice: '', // Result of the last chapter outline import or export
        outlineNoticeTone: 'info',
        // Unsaved changes guard
        compendiumDirty: false, // True when current entry has unsaved changes
        compendiumOriginalEntry: null, // Snapshot of entry when loaded for comparison
        showCompendiumUnsavedModal: false, // Show the unsaved changes confirmation modal
        pendingCompendiumAction: null, // { type: 'select', id } | { type: 'close' } | { type: 'category', category }

        // ========== AI Worker State ==========
        aiWorker: null,
        aiStatus: 'loading', // 'loading', 'ready', 'error', 'not-configured'
        aiStatusText: 'Initializing...',
        // True when the provider needs no browser key but the server that holds
        // it has none either, so nothing can generate until a key is added.
        aiKeyMissing: false,
        showModelLoading: false,
        loadingMessage: 'Setting up AI...',
        loadingProgress: 0,
        isInitializing: true, // Flag to prevent watchers from firing during init

        // ========== AI Configuration ==========
        aiMode: 'api', // 'local' or 'api'
        aiProvider: 'anthropic', // 'anthropic', 'openrouter', 'openai', 'google'
        aiApiKey: '',
        rememberAIKey: false,
        aiModel: '', // For API: model name, For local: filename from models folder
        aiEndpoint: '', // Custom endpoint URL
        // The provider the aiApiKey/aiEndpoint fields currently belong to, so each
        // provider keeps its own credentials while you switch between them.
        aiCredentialProvider: '',
        aiProviderKeys: {}, // provider -> API key
        aiProviderEndpoints: {}, // provider -> endpoint URL
        // Per-feature provider/model choices, and the temperature it is asked at.
        // An empty provider or model means "use the default settings above"; a null
        // temperature means "use the value the feature recommends" (AI_TASKS in
        // src/modules/ai-settings.js). Every task in AI_TASKS needs an entry here:
        // the settings list reads the row it is drawing, not a fallback.
        aiTaskSettings: {
            writing: { provider: '', model: '', temperature: null },
            drafting: { provider: '', model: '', temperature: null },
            scenes: { provider: '', model: '', temperature: null },
            workshop: { provider: '', model: '', temperature: null },
            feedback: { provider: '', model: '', temperature: null },
            summary: { provider: '', model: '', temperature: null }
        },
        availableLocalModels: [],
        showAIQuickStart: false,
        fetchingModels: false, // Loading state for model fetching
        modelsFetched: false, // Whether we've already fetched models for current provider

        // ========== GitHub Backup State ==========
        backupProvider: 'github',
        backupProviderOptions: [
            { id: 'github', name: 'GitHub Gist', available: true },
            { id: 'onedrive', name: 'OneDrive', available: false },
            { id: 'gdrive', name: 'Google Drive', available: false }
        ],
        githubToken: '',
        rememberGitHubToken: false,
        legacyBackupGistId: '',
        githubUsername: '',
        backupEnabled: false,
        lastBackupTime: null,
        backupStatus: '',
        showBackupSettings: false,
        showRestoreModal: false,
        backupList: [],
        currentProjectGistId: '',
        filesystemSaving: false,
        lastFilesystemSavePath: '',
        // Shared "last save" notice shown in the editor toolbar.
        saveNotice: '',
        saveNoticeTone: 'success',
        saveNoticeTimeout: null,
        // Manual save-to-database button state.
        projectSaving: false,
        projectSaveState: 'idle',
        projectSaveError: '',
        projectSaveTimeout: null,

        // ========== Generation Parameters ==========
        // What a step is asked for when it has no temperature of its own: the
        // per-step values live in AI_TASKS (src/modules/ai-settings.js), and a step
        // can be given one of its own in AI Settings.
        temperature: 0.8,
        maxTokens: 300,
        useProviderDefaults: false, // Don't send temperature/maxTokens, let provider use their defaults
        forceNonStreaming: false, // Force non-streaming mode for models that don't support it
        // What a prompt may run to before the app says so, and whether context may
        // be given up to stay inside it. See src/modules/context-budget.js.
        promptBudget: 6000,
        // Whether the budget follows the context window of the model the prompt
        // goes to, instead of the one number above. See src/modules/model-budgets.js.
        followModelBudget: true,
        trimPromptContext: false,
        // The size of the prompt the current beat would send, for the line under
        // the beat input: the report from context-budget, and how to say it.
        promptSize: null,
        promptSizeText: '',
        promptSizeBusy: false,
        promptSizeTimer: null,

        // Feedback on a draft: the notes the panel is holding, and the read in
        // flight. See src/modules/draft-feedback.js.
        showDraftFeedback: false,
        feedbackScope: 'scene', // 'scene' or 'chapter'
        feedbackAspects: null, // null until the writer's choice is known, then aspect ids
        // What the writer says they were trying for, so a note can tell a thing done
        // on purpose from a thing gone wrong. Kept for the session, not saved.
        feedbackNote: '',
        feedbackNotes: [],
        feedbackBusy: false,
        feedbackStatus: '',
        feedbackTone: '',
        feedbackCopied: false,
        feedbackCopiedTimer: null,
        feedbackPreviewText: '',
        feedbackSource: '',
        feedbackTruncated: false,
        feedbackCharacters: 0,

        // ========== Available Models Per Provider ==========
        // Only models the provider still serves. A retired or deprecated model
        // belongs in RETIRED_MODELS in src/modules/ai-settings.js, which moves a
        // saved choice on to its replacement.
        providerModels: {
            openrouter: [],
            anthropic: [
                { id: 'claude-sonnet-5-5', name: 'Claude Sonnet 5.5', recommended: true },
                { id: 'claude-opus-5-5', name: 'Claude Opus 5.5' },
                { id: 'claude-haiku-5-5', name: 'Claude Haiku 5.5' }
            ],
            deepseek: [
                { id: 'deepseek-flash', name: 'DeepSeek V4.1 Flash', recommended: true },
                { id: 'deepseek-v4-pro', name: 'DeepSeek V4 Pro' }
            ],
            kimi: [
                { id: 'kimi-k3.1-pro', name: 'Kimi K3.1 Pro', recommended: true },
                { id: 'kimi-k3.1-pro-highspeed', name: 'Kimi K3.1 Pro Highspeed' },
                { id: 'kimi-k3', name: 'Kimi K3' }
            ],
            openai: [
                { id: 'gpt-6.2-sol', name: 'GPT-6.2 Sol', recommended: true },
                { id: 'gpt-6.2-astra', name: 'GPT-6.2 Astra' },
                { id: 'gpt-6.1-terra', name: 'GPT-6.1 Terra' },
                { id: 'gpt-6-luna', name: 'GPT-6 Luna' }
            ],
            google: [
                { id: 'gemini-3.8-flash', name: 'Gemini 3.8 Flash', recommended: true },
                { id: 'gemini-4-carbon', name: 'Gemini 4 Carbon' },
                { id: 'gemini-4-neon', name: 'Gemini 4 Neon' },
                { id: 'gemini-3.1-pro-preview', name: 'Gemini 3.1 Pro Preview' }
            ],
            lmstudio: [], // Models fetched dynamically from LM Studio server
            nanogpt: [] // NanoGPT models entered manually by user
        },

        // ========== Rewrite Selection UI with Modal ==========
        showRewriteBtn: false,
        selectedTextForRewrite: '',
        rewriteSelectionRange: null,
        rewriteScene: null,
        rewriteSourceContent: null,
        rewriteTextareaStart: null,
        rewriteTextareaEnd: null,
        showRewriteModal: false,
        rewriteOriginalText: '',
        rewriteOutput: '',
        rewriteInProgress: false,
        rewritePromptPreview: '',
        showRewritePromptPreview: false,
        // A named style from Editor.REWRITE_PRESETS, or 'custom' for the
        // author's own instruction; a saved prompt wins over both.
        rewritePresetId: 'tighter',
        rewriteCustomInstruction: '',
        // What the writer's own choice was before a draft feedback note put its
        // own instruction in the modal: a note is a one-off, and it gives the box
        // back when the modal closes. See holdRewriteChoice in src/modules/editor.js.
        rewriteHeldChoice: null,
        // What the model changed, as same/add/del runs, or null when the answer
        // is too long to diff.
        rewriteDiff: null,
        showRewriteDiff: false,
        selectedRewritePromptId: null,
        // Track last mouseup info to avoid treating selection mouseup as an explicit click
        _lastMouseUpTargetTag: null,
        _lastMouseUpTime: 0,

        // ========== Find and Replace in the Open Scene ==========
        showFindReplace: false,
        findQuery: '',
        findReplaceText: '',
        findMatchCase: false,
        findWholeWord: false,
        // Which match the editor is on, or -1 when it is not on one.
        findActiveIndex: -1,
        findNotice: '',

        // ========== Computed Properties ==========
        get hasWorkshopSessions() {
            return this.workshopSessions && this.workshopSessions.length > 0;
        },

        get currentSceneWords() {
            if (!this.currentScene || !this.currentScene.content) return 0;
            return this.countWords(this.currentScene.content);
        },

        get totalWords() {
            // Sum word counts by unique scene id to avoid double-counting duplicates
            const seen = new Set();
            let total = 0;
            for (const s of (this.scenes || [])) {
                if (!s || !s.id) continue;
                if (seen.has(s.id)) continue;
                seen.add(s.id);
                total += (s.wordCount || 0);
            }
            return total;
        }
    };
}

// Expose globally for Alpine.js
window.createAppState = createAppState;
