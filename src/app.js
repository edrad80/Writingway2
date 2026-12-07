/**
 * Main Application
 * Database and test helpers have been moved to separate modules (db.js, test-helpers.js)
 * See REFACTORING.md for the complete refactoring plan
 */

// Alpine.js App
document.addEventListener('alpine:init', () => {
    Alpine.data('app', () => {
        // Create initial state using factory (Phase 2 refactoring)
        const state = window.createAppState ? window.createAppState() : {};

        // Add Alpine lifecycle methods and app logic
        return {
            ...state,

            // Re-define computed getters that were lost during object spread
            // (spreading an object evaluates getters and copies static values, not the getter itself)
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
            },

            // Helper to update loading screen
            updateLoadingScreen(progress, status, tip) {
                try {
                    const screen = document.getElementById('loadingScreen');
                    const bar = document.getElementById('loadingBar');
                    const statusEl = document.getElementById('loadingStatus');
                    const tipEl = document.getElementById('loadingTip');

                    if (bar) bar.style.width = `${progress}%`;
                    if (statusEl && status) statusEl.textContent = status;
                    if (tipEl && tip) tipEl.textContent = tip;

                    this.initProgress = progress;
                } catch (e) {
                    console.warn('Could not update loading screen:', e);
                }
            },

            // Hide loading screen when ready
            hideLoadingScreen() {
                try {
                    const screen = document.getElementById('loadingScreen');
                    // The motion layer fades the screen out with GSAP when it is active.
                    if (screen && !(window.Motion && window.Motion.hideLoadingScreen(screen))) {
                        screen.style.opacity = '0';
                        setTimeout(() => {
                            screen.style.display = 'none';
                        }, 500);
                    }
                    this.appReady = true;
                } catch (e) {
                    console.warn('Could not hide loading screen:', e);
                }
            },

            // Initialize
            async init() {
                window.setupWatchers(this);
                window.addEventListener('beforeunload', event => {
                    if (this.currentScene && (this.isSaving || this.saveTimeout || ['Unsaved', 'Save failed', 'Save conflict'].includes(this.saveStatus))) {
                        event.preventDefault();
                        event.returnValue = '';
                    }
                });
                // The story bible pages answer to the address: Back leaves the page
                // the app opened, a link or a reload opens it again, and editing the
                // address by hand opens the half it names. A hash change and a step
                // back both announce themselves, so both are answered here.
                const onAddressChange = () => { this.applyCodexPageFromAddress(); };
                window.addEventListener('popstate', onAddressChange);
                window.addEventListener('hashchange', onAddressChange);
                this.updateLoadingScreen(10, 'Initializing...', 'Checking startup method...');

                // Detect if opened via file:// protocol and warn user
                if (window.location.protocol === 'file:') {
                    const useFileDirect = confirm(
                        'IMPORTANT: Data Storage Location\n\n' +
                        'You opened Writingway directly (file://) instead of using start.bat\n\n' +
                        'This means:\n' +
                        '• Your projects are stored in a DIFFERENT database than start.bat\n' +
                        '• Local AI server will NOT be running\n' +
                        '• You cannot use local models without start.bat\n\n' +
                        'RECOMMENDATION: Close this and run start.bat instead.\n\n' +
                        'Click OK to continue anyway (different database)\n' +
                        'Click Cancel to see instructions'
                    );

                    if (!useFileDirect) {
                        document.body.innerHTML = `
                        <div style="display:flex;align-items:center;justify-content:center;min-height:100vh;background:#1a1a1a;color:#e0e0e0;font-family:system-ui,-apple-system,sans-serif;padding:20px;">
                            <div style="max-width:600px;background:#2a2a2a;border:2px solid #4a9eff;border-radius:12px;padding:32px;">
                                <h1 style="margin:0 0 16px 0;color:#4a9eff;font-size:24px;">How to Start Writingway</h1>
                                <ol style="line-height:1.8;padding-left:24px;margin:16px 0;">
                                    <li>Close this browser tab</li>
                                    <li>Navigate to your Writingway folder: <code style="background:#1a1a1a;padding:2px 6px;border-radius:4px;">E:\\Writingway2</code></li>
                                    <li>Double-click <code style="background:#1a1a1a;padding:2px 6px;border-radius:4px;color:#4a9eff;font-weight:600;">start.bat</code></li>
                                </ol>
                                <div style="background:rgba(74,158,255,0.1);border:1px solid rgba(74,158,255,0.3);border-radius:8px;padding:16px;margin-top:20px;">
                                    <p style="margin:0;font-size:14px;"><strong>Why?</strong></p>
                                    <p style="margin:8px 0 0 0;font-size:13px;line-height:1.6;">
                                        start.bat ensures:<br>
                                        • Unified project database (http://localhost:8000)<br>
                                        • Local AI server running with GPU support<br>
                                        • Fast model loading (2-3 seconds vs minutes)<br>
                                        • Proper CORS and security settings
                                    </p>
                                </div>
                                <button onclick="window.close()" style="margin-top:20px;padding:10px 20px;background:#4a9eff;color:white;border:none;border-radius:6px;cursor:pointer;font-size:14px;font-weight:600;">Close This Tab</button>
                            </div>
                        </div>
                    `;
                        return;
                    }
                }

                this.updateLoadingScreen(20, 'Loading projects...', 'Accessing local database...');

                // Load projects and show projects view instead of auto-loading
                try {
                    await this.loadProjects();
                    // Show projects landing page
                    this.showProjectsView = true;
                } catch (e) {
                    console.error('Failed to load projects:', e);
                }

                this.updateLoadingScreen(30, 'Checking local AI...', 'Looking for GGUF models and llama.cpp...');
                await this.fetchRuntimeInfo();

                this.updateLoadingScreen(40, 'Loading AI settings...', 'Configuring generation parameters...');

                // Load AI settings from localStorage
                await this.loadAISettings();

                this.updateLoadingScreen(50, 'Initializing AI...', 'This may take 2-3 minutes on first run...');

                // Initialize tab sync for multi-tab coordination
                if (window.TabSync && typeof window.TabSync.init === 'function') {
                    try {
                        window.TabSync.init(this);
                        console.log('✅ Multi-tab sync initialized');
                    } catch (e) {
                        console.warn('Tab sync init failed:', e);
                    }
                }

                // Initialize AI via extracted module (src/ai.js)
                if (window.AI && typeof window.AI.init === 'function') {
                    try {
                        await window.AI.init(this);
                    } catch (e) {
                        console.error('AI init failed:', e);
                        this.aiStatus = 'error';
                        this.aiStatusText = 'AI init failed';
                        this.showModelLoading = false;
                    }
                } else {
                    // Fallback if ai.js is not loaded
                    this.aiStatus = 'error';
                    this.aiStatusText = 'AI module missing';
                    this.showModelLoading = false;
                }

                if (this.shouldOfferLlamaSetup()) {
                    this.showLlamaSetupWizard = true;
                }

                // Global Escape key handler to close slide panels / settings
                // BUT ignore when focus is inside an input/textarea or contenteditable element
                document.addEventListener('keydown', (e) => {
                    if (e.key === 'Escape' || e.key === 'Esc') {
                        try {
                            const ae = document.activeElement;
                            const tag = ae && ae.tagName ? ae.tagName.toUpperCase() : null;
                            const isEditable = ae && (ae.isContentEditable || tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT');
                            // Allow ESC to close the Summary panel even when its textarea is focused.
                            if (isEditable && this.showSummaryPanel) {
                                this.showSummaryPanel = false;
                                e.preventDefault();
                                e.stopPropagation();
                                return;
                            }
                            // Otherwise, don't close panels while typing in inputs/textareas
                            if (isEditable) return;
                        } catch (err) {
                            // ignore errors and continue
                        }

                        // Close all modals and slide panels if they're open
                        this.showAISettings = false;
                        this.showPromptsPanel = false;
                        this.showCodexPanel = false;
                        // The story bible page's address leaves with it.
                        if (window.CompendiumManager) window.CompendiumManager.leavePageAddress(this);
                        this.showNewProjectModal = false;
                        this.showRenameProjectModal = false;
                        this.showNewSceneModal = false;
                        this.showNewChapterModal = false;
                        this.showSummaryPanel = false;
                        // The prompt preview closes through its own path, which
                        // forgets the prompt it was holding.
                        this.closePromptPreview();
                        this.closeDraftFeedback();
                        // stop propagation so nested handlers don't re-open
                        e.preventDefault();
                        e.stopPropagation();
                    }

                    // Arrow key navigation for project carousel
                    if (this.showProjectsView && this.projects.length > 1) {
                        if (e.key === 'ArrowLeft') {
                            this.currentProjectCarouselIndex = (this.currentProjectCarouselIndex - 1 + this.projects.length) % this.projects.length;
                            e.preventDefault();
                        } else if (e.key === 'ArrowRight') {
                            this.currentProjectCarouselIndex = (this.currentProjectCarouselIndex + 1) % this.projects.length;
                            e.preventDefault();
                        } else if (e.key === 'Enter') {
                            // Open current carousel project
                            const currentProj = this.projects[this.currentProjectCarouselIndex];
                            if (currentProj) {
                                this.openProject(currentProj.id);
                                e.preventDefault();
                            }
                        }
                    }
                });

                // Track last mouseup target so we can ignore accidental clicks caused by selection mouseup
                document.addEventListener('mouseup', (ev) => {
                    try {
                        this._lastMouseUpTargetTag = ev && ev.target && ev.target.tagName ? ev.target.tagName.toUpperCase() : null;
                        this._lastMouseUpTime = Date.now();
                    } catch (e) { /* ignore */ }
                }, true);

                this.updateLoadingScreen(70, 'Loading features...', 'Setting up text-to-speech and updates...');

                // Check for updates on startup (silent mode). Hosted deployments
                // update through git, so the in-app updater is skipped there.
                if (window.UpdateChecker && !this.runtimeInfo.hosted) {
                    setTimeout(() => window.UpdateChecker.checkAndNotify(this, true), 2000);
                }

                // Initialize TTS voices
                if (window.TTS) {
                    // Load voices (they load async)
                    setTimeout(() => {
                        this.availableTTSVoices = window.TTS.getVoices();
                        // Load saved voice preference
                        const savedVoiceName = localStorage.getItem('writingway:ttsVoice');
                        if (savedVoiceName) {
                            this.ttsVoiceName = savedVoiceName;
                        }
                        // Load saved speed
                        const savedSpeed = localStorage.getItem('writingway:ttsSpeed');
                        if (savedSpeed) this.ttsSpeed = parseFloat(savedSpeed);
                    }, 500);
                }

                // Load light mode preference early to avoid flash
                this.loadLightModePreference();

                this.updateLoadingScreen(85, 'Almost ready...', 'Finalizing setup...');

                // Selection change handler: show Rewrite button when text is selected
                const self = this;
                const handleTextareaSelection = () => {
                    try {
                        const editor = document.querySelector('.editor-textarea');
                        if (!editor || editor.tagName !== 'TEXTAREA') {
                            self.showRewriteBtn = false;
                            return;
                        }

                        // Get selected text from textarea
                        const start = editor.selectionStart;
                        const end = editor.selectionEnd;

                        if (start === end) {
                            self.showRewriteBtn = false;
                            return;
                        }

                        const selectedText = editor.value.substring(start, end).trim();
                        if (!selectedText) {
                            self.showRewriteBtn = false;
                            return;
                        }

                        // Store selection info
                        self.selectedTextForRewrite = selectedText;
                        self.rewriteTextareaStart = start;
                        self.rewriteTextareaEnd = end;
                        self.showRewriteBtn = true;
                    } catch (e) {
                        // don't let selection code break the app
                        self.showRewriteBtn = false;
                    }
                };

                // Add listeners for selection changes in textarea
                document.addEventListener('mouseup', handleTextareaSelection);
                document.addEventListener('keyup', handleTextareaSelection);
                // Mount the beat splitter which allows resizing the beat textarea
                try { this.mountBeatSplitter(); } catch (err) { /* ignore */ }

                // Add global enforcement of LTR direction on editor
                document.addEventListener('DOMNodeInserted', () => {
                    const editor = document.querySelector('.editor-textarea[contenteditable="true"]');
                    if (editor) {
                        editor.setAttribute('dir', 'ltr');
                        editor.style.direction = 'ltr';
                        editor.style.unicodeBidi = 'normal';
                    }
                });

                // Also enforce on focus events
                document.addEventListener('focusin', (e) => {
                    if (e.target && e.target.classList && e.target.classList.contains('editor-textarea')) {
                        e.target.setAttribute('dir', 'ltr');
                        e.target.style.direction = 'ltr';
                        e.target.style.unicodeBidi = 'normal';
                    }
                }, true);

                // Load GitHub backup settings (with error handling to not block initialization)
                try {
                    if (window.GitHubBackup && typeof window.GitHubBackup.loadBackupSettings === 'function') {
                        window.GitHubBackup.loadBackupSettings(this);
                    }
                } catch (e) {
                    console.error('Failed to load backup settings:', e);
                }

                // Final step: hide loading screen
                this.updateLoadingScreen(100, 'Ready!', 'Welcome to Writingway');
                setTimeout(() => {
                    this.hideLoadingScreen();
                    // Now that initialization is complete, enable watchers
                    this.isInitializing = false;
                }, 300);
            },

            // Compute selection coordinates inside a textarea by mirroring styles into a hidden div.
            _getTextareaSelectionCoords(textarea, selectionIndex) {
                return window.Editor ? window.Editor.getTextareaSelectionCoords(textarea, selectionIndex) : null;
            },

            // Handle clicks on the floating Rewrite button: open modal with selected text
            handleRewriteButtonClick() {
                if (window.Editor) window.Editor.handleRewriteButtonClick(this);
            },

            buildRewritePrompt() {
                return window.Editor ? window.Editor.buildRewritePrompt(this) : '';
            },

            async performRewrite() {
                if (window.Editor) await window.Editor.performRewrite(this);
            },

            async acceptRewrite() {
                if (window.Editor) await window.Editor.acceptRewrite(this);
            },

            retryRewrite() {
                if (window.Editor) window.Editor.retryRewrite(this);
            },

            discardRewrite() {
                if (window.Editor) window.Editor.discardRewrite(this);
            },

            // The named rewrite styles (Tighter, More descriptive, Show don't
            // tell), a choice of custom instruction, and any saved rewrite
            // prompts, which are offered after them.
            get rewritePresets() {
                return (window.Editor && window.Editor.REWRITE_PRESETS) || [];
            },

            get rewriteSavedPrompts() {
                return (this.prompts || []).filter(prompt => prompt.category === 'rewrite');
            },

            // One line above the answer: how long it was and how long it is now.
            rewriteChangeSummary() {
                if (!this.rewriteOutput || this.rewriteInProgress) return '';
                const runs = this.rewriteDiff || [];
                const unchanged = runs.length > 0 && runs.every(run => run.type === 'same');
                return `${this.countWords(this.rewriteOriginalText)} words → ` +
                    `${this.countWords(this.rewriteOutput)} words${unchanged ? ', unchanged' : ''}`;
            },

            // Find and Replace in the open scene, delegated to FindReplace.
            toggleFindReplace() {
                if (window.FindReplace) window.FindReplace.toggle(this);
            },

            closeFindReplace() {
                if (this.showFindReplace) this.toggleFindReplace();
            },

            countFindMatches() {
                if (window.FindReplace) window.FindReplace.count(this);
            },

            findNext() {
                if (window.FindReplace) window.FindReplace.step(this, 1);
            },

            findPrevious() {
                if (window.FindReplace) window.FindReplace.step(this, -1);
            },

            // Enter steps forward through the matches, Shift+Enter back.
            findStepFromKey(event) {
                if (event && event.shiftKey) this.findPrevious();
                else this.findNext();
            },

            async replaceCurrentMatch() {
                if (window.FindReplace) await window.FindReplace.replaceCurrent(this);
            },

            async replaceAllMatches() {
                if (window.FindReplace) await window.FindReplace.replaceAllMatches(this);
            },

            // AI Configuration Functions - delegated to AISettings
            async fetchRuntimeInfo() {
                try {
                    const response = await fetch('/api/runtime-info', {
                        signal: AbortSignal.timeout(5000)
                    });
                    if (!response.ok) {
                        throw new Error(`HTTP ${response.status}`);
                    }

                    const info = await response.json();
                    this.runtimeInfo = {
                        ...this.runtimeInfo,
                        ...info
                    };

                    this.availableLocalModels = Array.isArray(info.ggufModels) ? info.ggufModels.slice() : [];

                    if (!this.runtimeInfo.localAIAvailable && this.aiMode === 'local') {
                        this.aiMode = 'api';
                    }

                    if (!this.llamaInstallChoice) {
                        this.llamaInstallChoice = (this.runtimeInfo.llamaInstallChoices[0] || {}).id || 'cpu';
                    }
                } catch (e) {
                    console.warn('Failed to fetch runtime info:', e);
                }
            },

            hasLocalAIAvailable() {
                return !!this.runtimeInfo.localAIAvailable;
            },

            hasGGUFModels() {
                return !!this.runtimeInfo.hasGGUFModels;
            },

            needsLlamaInstall() {
                return this.hasGGUFModels() && !this.runtimeInfo.hasLlamaServer &&
                    Array.isArray(this.runtimeInfo.llamaInstallChoices) && this.runtimeInfo.llamaInstallChoices.length > 0;
            },

            shouldOfferLlamaSetup() {
                return !!this.runtimeInfo.llamaSetupRecommended && !this.llamaInstallComplete;
            },

            openLlamaSetupWizard() {
                if (this.runtimeInfo.llamaInstallChoices.length > 0 && !this.llamaInstallChoice) {
                    this.llamaInstallChoice = this.runtimeInfo.llamaInstallChoices[0].id;
                }
                this.llamaInstallError = '';
                this.llamaInstallStatus = '';
                this.showLlamaSetupWizard = true;
            },

            dismissLlamaSetupWizard() {
                if (this.isInstallingLlama || this.llamaInstallComplete) return;
                this.showLlamaSetupWizard = false;
                this.llamaInstallError = '';
                this.llamaInstallStatus = '';
            },

            async installLlamaCpp() {
                if (this.isInstallingLlama) return;

                this.llamaInstallError = '';
                this.llamaInstallStatus = 'Downloading llama.cpp...';
                this.isInstallingLlama = true;

                try {
                    const response = await fetch('/api/install-llama', {
                        method: 'POST',
                        headers: {
                            'Content-Type': 'application/json'
                        },
                        body: JSON.stringify({
                            variant: this.llamaInstallChoice || 'cpu'
                        })
                    });

                    const result = await response.json().catch(() => ({}));
                    if (!response.ok || !result.ok) {
                        throw new Error(result.error || `HTTP ${response.status}`);
                    }

                    this.llamaInstallStatus = `Installed ${result.assetName}. Restart Writingway to enable local AI.`;
                    this.llamaInstallComplete = true;
                    this.runtimeInfo = {
                        ...this.runtimeInfo,
                        hasLlamaServer: true
                    };
                } catch (e) {
                    console.error('llama.cpp install failed:', e);
                    this.llamaInstallError = e.message || String(e);
                    this.llamaInstallStatus = '';
                } finally {
                    this.isInstallingLlama = false;
                }
            },

            async shutdownForRestart() {
                try {
                    if (!await window.Save.flush(this)) return;
                    const response = await fetch('/api/shutdown', {
                        method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{}'
                    });
                    if (!response.ok) throw new Error('Shutdown failed');
                } catch (e) {
                    this.llamaInstallError = e.message;
                    return;
                }
                document.body.innerHTML = `
                        <div style="display:flex;align-items:center;justify-content:center;min-height:100vh;background:#181818;color:#f0f0f0;font-family:system-ui,-apple-system,sans-serif;padding:24px;">
                            <div style="max-width:620px;background:#232323;border:1px solid rgba(102,187,106,0.35);border-radius:14px;padding:32px;">
                                <h1 style="margin:0 0 12px 0;font-size:28px;color:#66bb6a;">llama.cpp installed</h1>
                                <p style="margin:0 0 12px 0;line-height:1.7;color:rgba(255,255,255,0.84);">
                                    Writingway has shut down so the local AI backend can be started cleanly.
                                </p>
                                <p style="margin:0;line-height:1.7;color:rgba(255,255,255,0.84);">
                                    Close this tab, then run <code style="background:#101010;padding:2px 6px;border-radius:4px;">start.sh</code> or <code style="background:#101010;padding:2px 6px;border-radius:4px;">start.bat</code> again.
                                </p>
                            </div>
                        </div>
                    `;
            },

            async fetchProviderModels() {
                await window.AISettings.fetchProviderModels(this);
            },
            async scanLocalModels() {
                await window.AISettings.scanLocalModels(this);
            },
            saveGenerationParams() {
                window.AISettings.saveGenerationParams(this);
            },
            async saveAISettings() {
                await window.AISettings.saveAISettings(this);
            },
            async loadAISettings() {
                await window.AISettings.loadAISettings(this);
            },

            // Per-feature (writing / workshop) provider and model selection
            aiTaskList() {
                return window.AISettings.AI_TASKS;
            },
            aiProviderList() {
                return window.AISettings.AI_PROVIDERS;
            },
            aiTaskProvider(taskId) {
                return window.AISettings.effectiveProvider(this, taskId);
            },
            aiTaskModelChoices(taskId) {
                return window.AISettings.taskModelChoices(this, taskId);
            },
            aiProviderModelChoices(provider, current) {
                return window.AISettings.providerModelChoices(this, provider, current);
            },
            aiTaskNeedsKey(taskId) {
                return window.AISettings.taskNeedsKey(this, taskId);
            },
            // The context window of the model a feature runs on, when the provider
            // publishes one this app knows: shown so the budget below makes sense.
            // See src/modules/model-budgets.js.
            aiTaskWindowText(taskId) {
                if (!window.ModelBudgets || !window.AISettings) return '';
                const resolved = window.AISettings.resolveTask(this, taskId);
                return window.ModelBudgets.windowText(resolved.provider, resolved.model);
            },
            async switchAIProvider(provider) {
                await window.AISettings.switchProvider(this, provider);
            },
            async setAITaskProvider(taskId, provider) {
                await window.AISettings.setTaskProvider(this, taskId, provider);
            },
            async refreshTaskModels(taskId) {
                await window.AISettings.fetchProviderModelsFor(this, this.aiTaskProvider(taskId));
            },
            // How much room a feature gives the model: prose wants room to
            // surprise, a read of the draft wants the same answer twice. Each
            // feature has a value it recommends (see AI_TASKS in
            // src/modules/ai-settings.js), and the slider changes it for that
            // feature alone.
            aiTaskTemperature(taskId) {
                if (!window.AISettings || typeof window.AISettings.taskTemperature !== 'function') {
                    return Number(this.temperature) || 0.8;
                }
                const own = (this.aiTaskSettings && this.aiTaskSettings[taskId]) || {};
                return window.AISettings.taskTemperature(this, own, taskId);
            },
            aiTaskRecommendedTemperature(taskId) {
                const entry = (window.AISettings ? window.AISettings.AI_TASKS : [])
                    .find(task => task.id === taskId);
                return entry ? entry.temperature : null;
            },
            setAITaskTemperature(taskId, value) {
                const number = Number(value);
                const config = {
                    ...((this.aiTaskSettings && this.aiTaskSettings[taskId]) || {}),
                    temperature: Number.isFinite(number) && number > 0 ? number : null
                };
                this.aiTaskSettings = { ...this.aiTaskSettings, [taskId]: config };
                this.saveGenerationParams();
            },
            // The app-wide slider sets every step at once, which is what a writer
            // reaching for it means. A step can then be given a value of its own.
            setAllTaskTemperatures(value) {
                const number = Number(value);
                if (!Number.isFinite(number) || number <= 0) return;
                const settings = { ...this.aiTaskSettings };
                for (const task of this.aiTaskList()) {
                    settings[task.id] = { ...(settings[task.id] || {}), temperature: number };
                }
                this.aiTaskSettings = settings;
            },

            // Update Checker
            async checkForUpdates() {
                if (window.UpdateChecker) {
                    await window.UpdateChecker.checkAndNotify(this, false);
                }
            },

            // TTS: Toggle reading current scene aloud
            toggleTTS() {
                if (!window.TTS) {
                    alert('Text-to-Speech not available');
                    return;
                }

                if (this.isReading) {
                    // Stop reading
                    window.TTS.stop();
                    this.isReading = false;
                } else {
                    // Start reading current scene (only works in preview mode)
                    if (!this.currentScene) {
                        alert('No scene selected to read');
                        return;
                    }

                    if (!this.showMarkdownPreview) {
                        alert('Switch to Preview mode to use Read Aloud');
                        return;
                    }

                    // Read from preview (Markdown rendered as plain text)
                    const preview = document.querySelector('.editor-preview');
                    const text = preview ? preview.innerText.trim() : '';

                    if (!text || text.length === 0) {
                        alert('Scene is empty - nothing to read');
                        return;
                    }

                    this.isReading = true;

                    // Find voice object by name
                    let voiceObj = null;
                    if (this.ttsVoiceName) {
                        voiceObj = this.availableTTSVoices.find(v => v.name === this.ttsVoiceName);
                    }

                    // Read with current settings
                    window.TTS.speak(text, {
                        voice: voiceObj,
                        rate: this.ttsSpeed,
                        onEnd: () => {
                            this.isReading = false;
                        }
                    });
                }
            },

            // Save TTS settings to localStorage
            saveTTSSettings() {
                if (this.ttsVoiceName) {
                    localStorage.setItem('writingway:ttsVoice', this.ttsVoiceName);
                }
                localStorage.setItem('writingway:ttsSpeed', this.ttsSpeed.toString());
            },

            // Toggle light/dark mode and persist preference
            toggleLightMode() {
                document.documentElement.classList.toggle('light-mode', this.lightMode);
                document.body.classList.toggle('light-mode', this.lightMode);
                localStorage.setItem('writingway:lightMode', this.lightMode ? 'true' : 'false');
            },

            // Load light mode preference from localStorage
            loadLightModePreference() {
                const saved = localStorage.getItem('writingway:lightMode');
                this.lightMode = saved === 'true';
                document.documentElement.classList.toggle('light-mode', this.lightMode);
                document.body.classList.toggle('light-mode', this.lightMode);
            },

            // Wire up the draggable beat splitter. Runs after Alpine has mounted.
            mountBeatSplitter() {
                const clamp = (v, a, b) => Math.max(a, Math.min(b, v));

                const wireSplitter = () => {
                    const separator = document.querySelector('.beat-separator');
                    const beat = document.querySelector('.beat-input');
                    if (!separator || !beat) return false;

                    // Try restore saved height
                    try {
                        const raw = localStorage.getItem('ww2_beatHeight');
                        if (raw) {
                            const parsed = parseInt(raw, 10);
                            if (!isNaN(parsed)) {
                                const style = window.getComputedStyle(beat);
                                const minH = parseInt(style.minHeight) || 40;
                                const maxH = parseInt(style.maxHeight) || 1000;
                                const restored = clamp(parsed, minH, maxH);
                                beat.style.height = restored + 'px';
                            }
                        }
                    } catch (err) { /* ignore storage errors */ }

                    let dragging = false;
                    let startY = 0;
                    let startHeight = 0;

                    const mouseMove = (e) => {
                        if (!dragging) return;
                        const clientY = (e.touches && e.touches[0]) ? e.touches[0].clientY : e.clientY;
                        const delta = startY - clientY;
                        let newH = startHeight + delta;
                        const style = window.getComputedStyle(beat);
                        const minH = parseInt(style.minHeight) || 40;
                        const maxH = parseInt(style.maxHeight) || 1000;
                        newH = clamp(newH, minH, maxH);
                        beat.style.height = newH + 'px';
                        beat.dataset._lastHeight = String(newH);
                        e.preventDefault();
                    };

                    const stop = () => {
                        if (!dragging) return;
                        dragging = false;
                        document.removeEventListener('mousemove', mouseMove);
                        document.removeEventListener('touchmove', mouseMove);
                        document.removeEventListener('mouseup', stop);
                        document.removeEventListener('touchend', stop);
                        document.body.style.userSelect = '';
                        try {
                            const finalH = parseInt(beat.dataset._lastHeight || beat.clientHeight || 0, 10);
                            if (!isNaN(finalH) && finalH > 0) {
                                localStorage.setItem('ww2_beatHeight', String(finalH));
                            }
                        } catch (err) { /* ignore storage errors */ }
                    };

                    const start = (e) => {
                        dragging = true;
                        startY = (e.touches && e.touches[0]) ? e.touches[0].clientY : e.clientY;
                        startHeight = beat.clientHeight;
                        document.addEventListener('mousemove', mouseMove, { passive: false });
                        document.addEventListener('touchmove', mouseMove, { passive: false });
                        document.addEventListener('mouseup', stop);
                        document.addEventListener('touchend', stop);
                        document.body.style.userSelect = 'none';
                        e.preventDefault();
                    };

                    separator.addEventListener('mousedown', start);
                    separator.addEventListener('touchstart', start, { passive: false });
                    return true;
                };

                const tryWire = () => {
                    if (wireSplitter()) return;
                    const t = setInterval(() => {
                        if (wireSplitter()) clearInterval(t);
                    }, 150);
                };

                tryWire();
            },



            async loadLastProject() {
                await window.ProjectManager.loadLastProject(this);
            },

            // Open the summary slide-panel for a scene (foundation - placeholder)
            async openSceneSummary(sceneId) {
                try {
                    const scene = (this.scenes || []).find(s => s.id === sceneId) || (this.currentScene && this.currentScene.id === sceneId ? this.currentScene : null);
                    this.summaryTargetSceneId = sceneId;
                    this.summaryDraftSource = null;
                    this.summaryTargetChapterId = null;
                    this.summaryText = (scene && (scene.summary || '')) || '';
                    // Load tags (array to comma-separated string)
                    this.sceneTags = (scene && scene.tags && Array.isArray(scene.tags)) ? scene.tags.join(', ') : '';
                    this.showSummaryPanel = true;
                } catch (e) {
                    console.error('openSceneSummary error', e);
                }
            },

            // Open the summary slide-panel for a chapter
            async openChapterSummary(chapterId) {
                try {
                    const chapter = (this.chapters || []).find(c => c.id === chapterId);
                    this.summaryTargetChapterId = chapterId;
                    this.summaryTargetSceneId = null;
                    this.summaryText = (chapter && (chapter.summary || '')) || '';
                    this.sceneTags = ''; // Clear tags for chapters
                    this.loadChapterOutlineFields(chapter);
                    this.showSummaryPanel = true;
                } catch (e) {
                    console.error('openChapterSummary error', e);
                }
            },

            // A chapter's outline: the beats it is written from, the titles of its
            // scenes, then the outline sheet's other columns, in the sheet's order.
            // A chapter that has only ever known its beats as scenes gets them from
            // there, so the panel always shows the outline the chapter holds.
            loadChapterOutlineFields(chapter) {
                const fields = { ...((chapter && chapter.fields) || {}) };
                const scenes = (chapter && chapter.scenes) || [];
                const csv = window.OutlineCsv;
                if (csv) {
                    const blank = name => !String(fields[name] || '').trim();
                    if (scenes.length && blank(csv.BEATS_COLUMN)) {
                        fields[csv.BEATS_COLUMN] = scenes
                            .map(scene => String(scene.summary || scene.title || '').trim())
                            .filter(Boolean).join('\n');
                    }
                    if (scenes.length && blank(csv.SCENES_COLUMN)) {
                        fields[csv.SCENES_COLUMN] = scenes
                            .map(scene => String(scene.title || '').trim()).filter(Boolean).join('\n');
                    }
                    for (const name of [csv.BEATS_COLUMN, csv.SCENES_COLUMN]) {
                        if (!(name in fields)) fields[name] = '';
                    }
                }
                const order = csv ? csv.COLUMNS : [];
                const known = (csv ? [csv.BEATS_COLUMN, csv.SCENES_COLUMN] : [])
                    .concat((csv ? csv.FIELD_NAMES : []).filter(name => name in fields))
                    .sort((one, other) => order.indexOf(one) - order.indexOf(other));
                this.chapterOutlineFields = fields;
                this.chapterOutlineFieldNames = known.concat(
                    Object.keys(fields).filter(name => !known.includes(name)));
            },

            // How many fields the chapter outline shows, said properly
            chapterOutlineFieldCount() {
                const total = (this.chapterOutlineFieldNames || []).length;
                return `${total} field${total === 1 ? '' : 's'}`;
            },

            // The outline fields as they should be stored: the filled ones only.
            chapterOutlineFieldValues() {
                const values = {};
                for (const [name, value] of Object.entries(this.chapterOutlineFields || {})) {
                    const text = String(value || '').trim();
                    if (text) values[name] = text;
                }
                return values;
            },

            // The chapter the summary panel is open on
            summaryChapter() {
                if (!this.summaryTargetChapterId) return null;
                return (this.chapters || []).find(chapter => chapter.id === this.summaryTargetChapterId) || null;
            },

            // Where a chapter's scenes are worked: the chapter the panel opened, or
            // (with 'editor') the chapter above the prose the writer is looking at.
            chapterSceneTarget(where) {
                if (where === 'editor') {
                    const chapter = this.openChapter();
                    return { chapter, fields: (chapter && chapter.fields) || {} };
                }
                return { chapter: this.summaryChapter(), fields: this.chapterOutlineFields || {} };
            },

            // What Create scenes would do: one scene per beat, a scene the chapter
            // already holds updated rather than added a second time. The beats name
            // the scenes; the Scenes field is the list of scenes the chapter holds.
            chapterScenePlan(where) {
                const empty = { total: 0, added: 0, changed: 0 };
                if (!window.OutlineManager || !window.OutlineCsv) return empty;
                const { chapter, fields } = this.chapterSceneTarget(where);
                const plan = window.OutlineManager.planScenes(
                    window.OutlineCsv.scenesFromBeats(window.OutlineCsv.beatsIn(fields)),
                    (chapter && chapter.scenes) || []);
                return {
                    total: plan.length,
                    added: plan.filter(item => !item.scene).length,
                    changed: plan.filter(item => item.scene).length
                };
            },

            chapterScenesReady(where) {
                return !this.chapterScenesBusy && this.chapterScenePlan(where).total > 0;
            },

            // The button says what it is about to do
            chapterScenesLabel(where) {
                const scenes = n => `${n} scene${n === 1 ? '' : 's'}`;
                const plan = this.chapterScenePlan(where);
                if (!plan.total) return 'Create scenes';
                if (!plan.added) return `Update ${scenes(plan.total)}`;
                return `Create ${scenes(plan.added)}` + (plan.changed ? `, update ${plan.changed}` : '');
            },

            chapterScenesHint(where) {
                const plan = this.chapterScenePlan(where);
                if (!plan.total) return 'Add the chapter\'s beats to its outline first';
                return `One scene per beat: ${plan.added} new, ${plan.changed} updating a scene the chapter already has`;
            },

            // The scenes the chapter holds, as the chapter panel lists them: the
            // titles and the beat each one plays, to correct before the chapter is
            // drafted from them.
            chapterSceneRows(where) {
                const { chapter } = this.chapterSceneTarget(where);
                return (chapter && chapter.scenes) || [];
            },

            chapterSceneCount(where) {
                const total = this.chapterSceneRows(where).length;
                return total ? `${total} scene${total === 1 ? '' : 's'}` : '';
            },

            // Make the scenes the chapter outline names, and keep the outline it was
            // built from on the chapter.
            async createChapterScenes(where) {
                const { chapter, fields } = this.chapterSceneTarget(where);
                if (!chapter || !window.OutlineManager) return;
                this.chapterScenesBusy = true;
                try {
                    const result = await window.OutlineManager.createChapterScenes(this, chapter, { fields });
                    if (result.ok) {
                        // The beats and the scene titles as they were just written,
                        // with anything else typed left as it is. The chapter may have
                        // been reloaded, so the outline goes back onto the fresh copy.
                        const held = (this.chapters || []).find(item => item.id === chapter.id) || chapter;
                        held.fields = { ...result.fields };
                        if (where !== 'editor') this.chapterOutlineFields = { ...result.fields };
                    } else if (result.total) {
                        window.OutlineManager.setNotice(this, 'Nothing was added', 'info', 3000);
                    }
                } finally {
                    this.chapterScenesBusy = false;
                }
            },

            // The chapter the editor is on: the one the open scene belongs to
            openChapter() {
                const scene = this.currentScene;
                if (!scene) return null;
                const chapters = this.chapters || [];
                return chapters.find(chapter => chapter.id === scene.chapterId)
                    || chapters.find(chapter => (chapter.scenes || []).some(item => item.id === scene.id))
                    || null;
            },

            // The scenes of that chapter, in order: the strip above the editor
            openChapterScenes() {
                const chapter = this.openChapter();
                return (chapter && chapter.scenes) || [];
            },

            openChapterSceneCount() {
                const total = this.openChapterScenes().length;
                return `${total} scene${total === 1 ? '' : 's'}`;
            },

            // A scene dropped from the row that holds it: the deletion the sidebar's
            // Scene Options already does, asked about here, by name and with the
            // prose it carries, where the chapter is being read.
            async removeSceneRow(scene) {
                if (!scene || !scene.id || !window.SceneManager) return;
                const name = String(scene.title || '').trim() || 'this scene';
                const words = Number(scene.wordCount) || 0;
                const prose = words ? ` and its ${words.toLocaleString('en-US')} words` : '';
                if (!confirm(`Delete "${name}"${prose}? This cannot be undone.`)) return;
                this.sceneStripStatus = 'Deleting…';
                await window.SceneManager.deleteScene(this, scene.id, { asked: true });
                this.sceneStripStatus = 'Deleted';
            },

            // A scene title or beat edited in the strip is saved onto the scene
            async saveSceneRow(scene) {
                if (!scene || !scene.id) return;
                const title = String(scene.title || '').trim();
                const summary = String(scene.summary || '').trim();
                if (!title) {
                    this.sceneStripStatus = 'A scene needs a title';
                    await this.loadChapters();
                    return;
                }
                this.sceneStripStatus = 'Saving...';
                try {
                    const now = Date.now();
                    // The beat as the scene held it before this edit, so the outline
                    // on the chapter can follow it.
                    const stored = await db.scenes.get(scene.id);
                    const previous = String((stored && stored.summary) || '').trim();
                    await db.scenes.update(scene.id, {
                        title,
                        summary,
                        modified: new Date(),
                        updatedAt: now
                    });
                    // The editor strip and the panel row both edit this same scene
                    // object, so the text the writer has typed is left exactly as it
                    // is: only the bookkeeping is written back, and a scene typed
                    // into again during the save keeps that text and saves it on the
                    // change it fires.
                    for (const item of this.scenes || []) {
                        if (item.id === scene.id) item.updatedAt = now;
                    }
                    scene.updatedAt = now;
                    if (window.TabSync) {
                        window.TabSync.broadcast(window.TabSync.MSG_TYPES.SCENE_SAVED, {
                            id: scene.id,
                            projectId: scene.projectId,
                            chapterId: scene.chapterId,
                            updatedAt: now
                        });
                    }
                    if (previous !== summary) await this.followBeat(scene, previous, summary);
                    this.sceneStripStatus = 'Saved';
                } catch (e) {
                    console.error('Failed to save the scene row:', e);
                    this.sceneStripStatus = 'Save failed';
                    await this.loadChapters();
                }
            },

            // A beat the writer edited above the editor replaces the same beat in
            // the chapter's own outline, so the panel and a later Create scenes do
            // not put the old wording back.
            async followBeat(scene, previous, next) {
                const csv = window.OutlineCsv;
                if (!csv || !scene || !previous) return;
                // The chapter the scene belongs to, which is not always the one the
                // editor is on: the panel edits the scenes of the chapter it opened.
                const chapter = (this.chapters || []).find(item => item.id === scene.chapterId)
                    || this.openChapter();
                if (!chapter) return;
                const key = value => String(value || '').replace(/\s+/g, ' ').trim().toLowerCase();
                const beats = csv.beatsIn(chapter.fields || {});
                const index = beats.findIndex(beat => key(beat) === key(previous));
                if (index === -1) return;
                beats[index] = next;
                const fields = { ...(chapter.fields || {}), [csv.BEATS_COLUMN]: beats.join('\n') };
                try {
                    await db.chapters.update(chapter.id, { fields, modified: new Date(), updatedAt: Date.now() });
                    chapter.fields = fields;
                    // The open panel holds a copy of those fields, so the outline it
                    // is showing follows the correction too.
                    if (this.summaryTargetChapterId === chapter.id && this.chapterOutlineFields) {
                        this.chapterOutlineFields[csv.BEATS_COLUMN] = fields[csv.BEATS_COLUMN];
                    }
                } catch (e) {
                    console.error('Failed to carry the beat onto the chapter outline:', e);
                }
            },

            // ---- Chapter draft: the chapter's prose, from its scenes ----

            // What a draft of the chapter would write: the chapter the panel opened,
            // or (with 'editor') the chapter above the prose.
            chapterDraftPlan(where) {
                const empty = {
                    scenes: [], write: [], skip: [], total: 0,
                    targetWords: 0, perSceneWords: 0, estimate: 0
                };
                const { chapter, fields } = this.chapterSceneTarget(where);
                if (!chapter || !window.ChapterDraft) return empty;
                return window.ChapterDraft.plan(chapter, fields);
            },

            chapterDraftReady(where) {
                if (this.chapterDraftBusy || !this.currentProject || this.aiStatus !== 'ready') return false;
                return this.chapterDraftPlan(where).write.length > 0;
            },

            // The button says what it is about to write
            chapterDraftLabel(where) {
                if (this.chapterDraftBusy) return 'Drafting…';
                const plan = this.chapterDraftPlan(where);
                const scenes = n => `${n} scene${n === 1 ? '' : 's'}`;
                if (!plan.write.length) return 'Generate chapter from scenes';
                return `Generate ${scenes(plan.write.length)} · ${plan.estimate.toLocaleString('en-US')} words`;
            },

            // What the button does, or what it is waiting for
            chapterDraftHint(where) {
                const plan = this.chapterDraftPlan(where);
                if (!this.currentProject) return 'Open a project first';
                if (!plan.total) return 'This chapter has no scenes yet: use Create scenes first';
                if (!plan.write.length) return `Every one of the ${plan.total} scenes already has prose`;
                if (this.aiStatus !== 'ready') return 'AI is not configured yet';
                const held = plan.skip.length
                    ? `, leaving the ${plan.skip.length === 1 ? 'scene' : `${plan.skip.length} scenes`} that ` +
                      `already ${plan.skip.length === 1 ? 'has' : 'have'} prose`
                    : '';
                return `Writes ${plan.write.length} of the ${plan.total} scenes in order${held}, about ` +
                    `${plan.estimate.toLocaleString('en-US')} words in all, from the story bible`;
            },

            async runChapterDraft(where) {
                const { chapter, fields } = this.chapterSceneTarget(where);
                if (!chapter || !window.ChapterDraft) return;
                await window.ChapterDraft.run(this, chapter, { fields });
            },

            cancelChapterDraft() {
                if (window.ChapterDraft) window.ChapterDraft.cancel(this);
            },

            // Placeholder: generate a quick summary from the scene content (client-side heuristic)
            async summarizeScene() {
                try {
                    const id = this.summaryTargetSceneId;
                    if (!id) return;

                    // Check if we should use AI or heuristic
                    const summaryPrompts = this.prompts.filter(p => p.category === 'summary');
                    const usePrompt = this.selectedSummaryPromptId
                        ? summaryPrompts.find(p => p.id === this.selectedSummaryPromptId)
                        : summaryPrompts[0]; // Use first summary prompt as default

                    const text = this.currentScene?.id === id ? this.currentScene.content :
                        (await db.content.get(id))?.text || '';
                    if (this.summaryTargetSceneId !== id) return;
                    this.summaryDraftSource = text;
                    if (!text) {
                        this.summaryText = '';
                        return;
                    }

                    // A summary prompt the writer picked, the app's own instruction
                    // when they have not, and the first sentences of the scene when
                    // there is no AI to call. See buildSummaryPrompt in generation.js.
                    if (window.Generation && this.aiStatus === 'ready') {
                        try {
                            this.summaryText = 'Generating summary...';
                            const messages = window.Generation.buildSummaryPrompt(text, usePrompt?.content || '');

                            let result = '';
                            await window.Generation.streamGeneration(messages, (token) => {
                                result += token;
                                if (this.summaryTargetSceneId === id) this.summaryText = result;
                            }, this, { task: 'summary' });
                            return;
                        } catch (aiError) {
                            console.warn('AI summary failed, falling back to heuristic:', aiError);
                            // Fall through to heuristic below
                        }
                    }

                    // Fallback: Simple heuristic: take first 2 sentences or first 200 chars
                    const sentences = text.match(/[^.!?]+[.!?]+/g) || [];
                    let summary = '';
                    if (sentences.length >= 2) {
                        summary = (sentences[0] + ' ' + sentences[1]).trim();
                    } else {
                        summary = text.replace(/\s+/g, ' ').trim().slice(0, 200);
                        if (text.length > 200) summary += '…';
                    }

                    if (this.summaryTargetSceneId === id) this.summaryText = summary;
                } catch (e) {
                    console.error('summarizeScene error', e);
                }
            },

            // Save the summary into IndexedDB and update in-memory scene
            async saveSceneSummary() {
                try {
                    const id = this.summaryTargetSceneId;
                    if (!id) return;

                    // Parse tags from comma-separated string to array
                    const tagsArray = this.sceneTags
                        .split(',')
                        .map(tag => tag.trim())
                        .filter(tag => tag.length > 0);

                    if (window.TabSync && !window.TabSync.isPrimaryTab()) return;
                    if (!await window.Save.flush(this) || this.summaryTargetSceneId !== id) return;
                    const source = this.summaryDraftSource;
                    const patch = {
                        summary: this.summaryText,
                        summaryUpdated: new Date().toISOString(),
                        summarySource: 'manual',
                        summaryStale: false,
                        tags: tagsArray,
                        modified: new Date()
                    };
                    await db.transaction('rw', db.scenes, db.content, async () => {
                        if (source != null) patch.summaryStale = ((await db.content.get(id))?.text || '') !== source;
                        if (!await db.scenes.update(id, patch)) throw new Error('Scene no longer exists');
                    });

                    const scene = this.scenes.find(item => item.id === id);
                    const chapterScene = this.chapters.find(chapter => chapter.id === scene?.chapterId)
                        ?.scenes?.find(item => item.id === id);
                    for (const target of [scene, chapterScene, this.currentScene]) {
                        if (target?.id === id) Object.assign(target, patch);
                    }

                    this.showSummaryPanel = false;
                    this.summaryTargetSceneId = null;
                    this.summaryText = '';
                    this.sceneTags = '';
                } catch (e) {
                    console.error('saveSceneSummary error', e);
                    alert('The scene summary could not be saved.');
                }
            },

            // Generate chapter summary from all scene summaries in the chapter
            async summarizeChapter() {
                try {
                    const id = this.summaryTargetChapterId;
                    if (!id) return;

                    const chapter = (this.chapters || []).find(c => c.id === id);
                    if (!chapter || !chapter.scenes || chapter.scenes.length === 0) {
                        this.summaryText = 'No scenes in this chapter to summarize.';
                        return;
                    }

                    // Check if we should use AI or heuristic
                    const summaryPrompts = this.prompts.filter(p => p.category === 'summary');
                    const usePrompt = this.selectedSummaryPromptId
                        ? summaryPrompts.find(p => p.id === this.selectedSummaryPromptId)
                        : summaryPrompts[0]; // Use first summary prompt as default

                    // Collect all scene summaries
                    const sceneSummaries = chapter.scenes
                        .filter(s => s.summary)
                        .map(s => `${s.title}: ${s.summary}`)
                        .join('\n\n');

                    if (!sceneSummaries) {
                        this.summaryText = 'No scene summaries available. Please summarize individual scenes first.';
                        return;
                    }

                    // A summary prompt the writer picked, the app's own instruction
                    // when they have not, and the scene summaries themselves when
                    // there is no AI to call.
                    if (window.Generation && this.aiStatus === 'ready') {
                        try {
                            this.summaryText = 'Generating chapter summary...';
                            const messages = window.Generation.buildSummaryPrompt(sceneSummaries, usePrompt?.content || '', { chapter: true });

                            console.log('🎯 Summarizing chapter with prompt:', usePrompt?.title || 'the built-in instruction');
                            console.log('📝 Chapter:', chapter.title);
                            console.log('📄 Scene summaries count:', chapter.scenes.filter(s => s.summary).length);

                            let result = '';
                            await window.Generation.streamGeneration(messages, (token) => {
                                if (result === '' && this.summaryText === 'Generating chapter summary...') {
                                    this.summaryText = '';
                                }
                                result += token;
                                this.summaryText = result;
                            }, this, { task: 'summary' });
                            return;
                        } catch (aiError) {
                            console.warn('AI chapter summary failed, falling back to heuristic:', aiError);
                            // Fall through to heuristic below
                        }
                    }

                    // Fallback: Simple concatenation of scene summaries
                    this.summaryText = sceneSummaries;
                } catch (e) {
                    console.error('summarizeChapter error', e);
                }
            },

            // Save the chapter summary into IndexedDB and update in-memory chapter
            async saveChapterSummary() {
                try {
                    const id = this.summaryTargetChapterId;
                    if (!id) return;

                    // Update DB
                    const outlineFields = this.chapterOutlineFieldValues();
                    try {
                        const cur = await db.chapters.get(id) || {};
                        const merged = Object.assign({}, cur, {
                            summary: this.summaryText,
                            summaryUpdated: new Date().toISOString(),
                            summarySource: 'manual',
                            summaryStale: false,
                            fields: outlineFields,
                            modified: new Date(),
                            id
                        });
                        await db.chapters.put(merged);
                    } catch (e) {
                        console.warn('[App] saveChapterSummary write/readback failed', e);
                    }

                    // Update in-memory chapters list
                    const ch = this.chapters.find(c => c.id === id);
                    if (ch) {
                        ch.summary = this.summaryText;
                        ch.summaryUpdated = new Date().toISOString();
                        ch.summarySource = 'manual';
                        ch.summaryStale = false;
                        ch.fields = outlineFields;
                    }

                    this.showSummaryPanel = false;
                    this.summaryTargetChapterId = null;
                    this.summaryText = '';
                    this.chapterOutlineFields = {};
                    this.chapterOutlineFieldNames = [];

                    console.log('✅ Chapter summary saved:', id);
                } catch (e) {
                    console.error('saveChapterSummary error', e);
                }
            },

            // Get all unique tags from scenes in the current project
            getAllTags() {
                const tagsSet = new Set();
                if (this.scenes && Array.isArray(this.scenes)) {
                    this.scenes.forEach(scene => {
                        if (scene.tags && Array.isArray(scene.tags)) {
                            scene.tags.forEach(tag => {
                                if (tag && tag.trim()) {
                                    tagsSet.add(tag.trim());
                                }
                            });
                        }
                    });
                }
                return Array.from(tagsSet).sort();
            },

            // Get all unique tags from compendium entries in the current project
            async getCompendiumTags() {
                const tagsSet = new Set();
                if (!this.currentProject) return [];
                try {
                    const entries = await db.compendium.where('projectId').equals(this.currentProject.id).toArray();
                    (entries || []).forEach(entry => {
                        if (entry.tags && Array.isArray(entry.tags)) {
                            entry.tags.forEach(tag => {
                                if (tag && tag.trim()) {
                                    tagsSet.add(tag.trim());
                                }
                            });
                        }
                    });
                } catch (e) {
                    console.warn('Failed to get compendium tags:', e);
                }
                return Array.from(tagsSet).sort();
            },

            // Context Panel Management
            toggleContextCompendium(entryId) {
                const index = this.contextPanel.compendiumIds.indexOf(entryId);
                if (index > -1) {
                    this.contextPanel.compendiumIds.splice(index, 1);
                } else {
                    this.contextPanel.compendiumIds.push(entryId);
                }
                this.saveContextPanel();
            },

            setContextChapter(chapterId, mode) {
                // mode: 'full', 'summary', or null
                if (mode === null) {
                    delete this.contextPanel.chapters[chapterId];
                } else {
                    this.contextPanel.chapters[chapterId] = mode;
                }
                this.saveContextPanel();
            },

            setContextScene(sceneId, mode) {
                // mode: 'full', 'summary', or null
                if (mode === null) {
                    delete this.contextPanel.scenes[sceneId];
                } else {
                    this.contextPanel.scenes[sceneId] = mode;
                }
                this.saveContextPanel();
            },

            toggleContextTag(tag) {
                const index = this.contextPanel.tags.indexOf(tag);
                if (index > -1) {
                    this.contextPanel.tags.splice(index, 1);
                } else {
                    this.contextPanel.tags.push(tag);
                }
                this.saveContextPanel();
            },

            toggleContextCompendiumTag(tag) {
                // Ensure compendiumTags array exists (for backwards compatibility)
                if (!this.contextPanel.compendiumTags) {
                    this.contextPanel.compendiumTags = [];
                }
                const index = this.contextPanel.compendiumTags.indexOf(tag);
                if (index > -1) {
                    this.contextPanel.compendiumTags.splice(index, 1);
                } else {
                    this.contextPanel.compendiumTags.push(tag);
                }
                this.saveContextPanel();
            },

            saveContextPanel() {
                // The prompt for the current beat is built from what the panel
                // holds, so its size is measured again whenever the panel changes.
                this.schedulePromptSize();
                // And what the panel now holds is what the suggestions leave out.
                this.scheduleBeatSuggestions();
                if (!this.currentProject) return;
                try {
                    const key = `writingway:contextPanel:${this.currentProject.id}`;
                    localStorage.setItem(key, JSON.stringify(this.contextPanel));
                } catch (e) {
                    console.warn('Failed to save context panel:', e);
                }
            },

            loadContextPanel() {
                if (!this.currentProject) return;
                try {
                    const key = `writingway:contextPanel:${this.currentProject.id}`;
                    const saved = localStorage.getItem(key);
                    if (saved) {
                        this.contextPanel = JSON.parse(saved);
                        // Ensure compendiumTags exists (backwards compatibility)
                        if (!this.contextPanel.compendiumTags) {
                            this.contextPanel.compendiumTags = [];
                        }
                    } else {
                        // Reset to default
                        this.contextPanel = {
                            compendiumIds: [],
                            chapters: {},
                            scenes: {},
                            tags: [],
                            compendiumTags: []
                        };
                    }
                } catch (e) {
                    console.warn('Failed to load context panel:', e);
                    this.contextPanel = {
                        compendiumIds: [],
                        chapters: {},
                        scenes: {},
                        tags: [],
                        compendiumTags: []
                    };
                }
            },

            // Project Management
            async createProject() {
                await window.ProjectManager.createProject(this, this.newProjectName);
            },

            async createDefaultScene() {
                await window.ProjectManager.createDefaultScene(this);
            },

            async loadProjects() {
                await window.ProjectManager.loadProjects(this);
            },

            async selectProject(projectId) {
                return window.ProjectManager.selectProject(this, projectId);
            },

            // Open project from carousel (used in landing page)
            async openProject(projectId) {
                if (await this.selectProject(projectId)) {
                    this.showProjectsView = false;
                    this.mobileSidebarOpen = false;
                    // A link straight to a story bible page opens it with the project.
                    await this.applyCodexPageFromAddress();
                }
            },

            // Navigate back to projects carousel
            async backToProjects() {
                if (!await window.Save.flush(this)) return;
                // The story bible page goes with the project it was showing.
                if (this.showCodexPanel && window.CompendiumManager) {
                    window.CompendiumManager.closePageForProject(this);
                }
                await window.ProjectManager.closeProject(this);
            },

            // Delete a project
            async deleteProject(projectId) {
                await window.ProjectManager.deleteProject(this, projectId);
            },

            // Rename a project from carousel
            async renameProject(project) {
                if (!project) return;
                const newName = prompt('Enter new project name:', project.name);
                if (!newName || newName === project.name) return;
                try {
                    await db.projects.update(project.id, { name: newName, modified: new Date() });
                    await this.loadProjects();
                } catch (e) {
                    console.error('Failed to rename project:', e);
                    alert('Failed to rename project.');
                }
            },

            // Update project cover image
            async updateProjectCover(projectId, file) {
                if (!file || !file.type.startsWith('image/')) {
                    alert('Please select an image file.');
                    return;
                }

                // Resize and convert to data URL
                const reader = new FileReader();
                reader.onload = async (e) => {
                    try {
                        const img = new Image();
                        img.onload = async () => {
                            // Resize to max 400x600 (book cover proportions)
                            const maxWidth = 400;
                            const maxHeight = 600;
                            let width = img.width;
                            let height = img.height;

                            if (width > maxWidth || height > maxHeight) {
                                const ratio = Math.min(maxWidth / width, maxHeight / height);
                                width = width * ratio;
                                height = height * ratio;
                            }

                            const canvas = document.createElement('canvas');
                            canvas.width = width;
                            canvas.height = height;
                            const ctx = canvas.getContext('2d');
                            ctx.drawImage(img, 0, 0, width, height);

                            const dataUrl = canvas.toDataURL('image/jpeg', 0.85);
                            await window.ProjectManager.updateProjectCover(this, projectId, dataUrl);
                            // Force UI update by creating a new array reference
                            this.projects = await db.projects.orderBy('created').reverse().toArray();
                        };
                        img.src = e.target.result;
                    } catch (err) {
                        console.error('Failed to process cover image:', err);
                        alert('Failed to process image.');
                    }
                };
                reader.readAsDataURL(file);
            },

            // Remove project cover image
            async removeProjectCover(projectId) {
                if (!projectId) return;
                try {
                    await db.projects.update(projectId, { coverImage: null, modified: new Date() });
                    this.projects = await db.projects.orderBy('created').reverse().toArray();
                } catch (e) {
                    console.error('Failed to remove cover:', e);
                }
            },

            // Import project from Writingway 1
            async importFromW1(event) {
                if (!window.W1Importer) {
                    alert('W1 Importer module not loaded');
                    return;
                }
                await window.W1Importer.importProject(this, event.target.files);
            },

            // Load persisted prose prompt selection for the current project (localStorage key per project)
            async loadSelectedProsePrompt() {
                await window.ProjectManager.loadSelectedProsePrompt(this);
            },

            // Persist selected prose prompt id per project
            saveSelectedProsePrompt(id) {
                window.ProjectManager.saveSelectedProsePrompt(this, id);
            },

            async renameCurrentProject() {
                await window.ProjectManager.renameCurrentProject(this, this.renameProjectName);
            },

            // Show export format selection modal
            async exportProject() {
                this.showExportModal = true;
            },

            async saveProjectToDisk() {
                if (window.FileSystemSave && typeof window.FileSystemSave.saveCurrentProject === 'function') {
                    const result = await window.FileSystemSave.saveCurrentProject(this);
                    if (!result || result.ok === false) {
                        alert('Backup download failed: ' + ((result && result.error) || 'Unknown error'));
                    }
                } else {
                    alert('Filesystem save module is not loaded.');
                }
            },

            // Manual save: write the current scene to the database now.
            async saveProjectToDatabase() {
                if (!window.Save || typeof window.Save.saveProject !== 'function') {
                    alert('Save module is not loaded.');
                    return;
                }
                const result = await window.Save.saveProject(this);
                if (!result || result.ok === false) {
                    alert('Save failed: ' + ((result && result.error) || 'Unknown error'));
                }
            },

            // Confirm and execute export based on selected format
            async confirmExport() {
                this.showExportModal = false;

                try {
                    // Call appropriate export function based on format
                    switch (this.exportFormat) {
                        case 'zip':
                            await window.ProjectManager.exportAsZip(this);
                            break;
                        case 'epub':
                            await window.ProjectManager.exportAsEpub(this);
                            break;
                        case 'html':
                            await window.ProjectManager.exportAsHtml(this);
                            break;
                        case 'txt':
                            await window.ProjectManager.exportAsTxt(this);
                            break;
                        default:
                            await window.ProjectManager.exportAsZip(this);
                    }

                    // Track last export time
                    if (this.currentProject) {
                        try {
                            const key = `writingway:lastExport:${this.currentProject.id}`;
                            localStorage.setItem(key, new Date().toISOString());
                            this.showExportReminder = false;
                            this.exportReminderDismissed = false;
                        } catch (e) {
                            console.warn('Could not save last export time:', e);
                        }
                    }
                } catch (e) {
                    console.error('Export error:', e);
                    alert('Export failed: ' + (e.message || e));
                }
            },

            checkExportReminder() {
                if (!this.currentProject) return;

                try {
                    const key = `writingway:lastExport:${this.currentProject.id}`;
                    const dismissKey = `writingway:exportReminderDismissed:${this.currentProject.id}`;
                    const lastExportStr = localStorage.getItem(key);
                    const dismissedStr = localStorage.getItem(dismissKey);

                    // If already dismissed for this session, don't show again
                    if (dismissedStr) {
                        const dismissedAt = new Date(dismissedStr);
                        const hoursSinceDismiss = (Date.now() - dismissedAt.getTime()) / (1000 * 60 * 60);
                        if (hoursSinceDismiss < 24) {
                            return; // Don't show if dismissed in last 24 hours
                        }
                    }

                    if (!lastExportStr) {
                        // Never exported - show reminder after they've been working for a bit
                        // Check if project has content (more than just default chapter)
                        const hasContent = this.scenes && this.scenes.length > 0 &&
                            this.scenes.some(s => s.wordCount > 100);
                        if (hasContent) {
                            this.showExportReminder = true;
                        }
                    } else {
                        // Check if it's been more than 7 days since last export
                        const lastExport = new Date(lastExportStr);
                        const daysSinceExport = (Date.now() - lastExport.getTime()) / (1000 * 60 * 60 * 24);
                        if (daysSinceExport > 7) {
                            this.showExportReminder = true;
                        }
                    }
                } catch (e) {
                    console.warn('Could not check export reminder:', e);
                }
            },

            dismissExportReminder() {
                this.showExportReminder = false;
                this.exportReminderDismissed = true;
                if (this.currentProject) {
                    try {
                        const dismissKey = `writingway:exportReminderDismissed:${this.currentProject.id}`;
                        localStorage.setItem(dismissKey, new Date().toISOString());
                    } catch (e) {
                        console.warn('Could not save reminder dismissal:', e);
                    }
                }
            },

            // Import a project from a ZIP file
            async importProject(e) {
                await window.ProjectManager.importProject(this, e);
            },

            // Prompts management
            async loadPrompts() {
                // Delegate to prompts module
                if (window.Prompts && typeof window.Prompts.loadPrompts === 'function') {
                    await window.Prompts.loadPrompts(this);
                    try { await this.loadSelectedProsePrompt(); } catch (e) { /* ignore */ }
                    return;
                }
                // Fallback: no-op
                this.prompts = [];
            },

            // Compendium methods - delegated to CompendiumManager
            async openCompendium(mode) {
                await window.CompendiumManager.openCompendium(this, mode);
            },
            // The story bible pages are pages of their own: the address says which
            // one is open, so a link or a reload comes back to it and Back leaves
            // it. Called on load, after a project opens, and whenever the address
            // changes.
            async applyCodexPageFromAddress() {
                if (!window.CompendiumManager) return;
                const mode = window.CompendiumManager.pageModeFromAddress();
                if (mode) {
                    // The address names a page: open it, or move to the half it
                    // names if another one is already on screen.
                    if (this.currentProject && (!this.showCodexPanel || this.codexPanelMode !== mode)) {
                        await this.openCompendium(mode);
                    }
                    return;
                }
                // No page in the address: the editor is what is left.
                if (this.showCodexPanel) window.CompendiumManager.closeCompendium(this, true);
            },
            async loadCompendiumCounts() {
                await window.CompendiumManager.loadCompendiumCounts(this);
            },
            async loadCompendiumCategory(category) {
                await window.CompendiumManager.loadCompendiumCategory(this, category);
            },
            // Get all compendium entries for the current project (for context panel)
            async getAllCompendiumEntries() {
                if (!this.currentProject) return [];
                try {
                    const entries = await db.compendium.where('projectId').equals(this.currentProject.id).toArray();
                    return entries || [];
                } catch (e) {
                    console.error('Failed to load all compendium entries:', e);
                    return [];
                }
            },
            async createCompendiumEntry(category) {
                await window.CompendiumManager.createCompendiumEntry(this, category);
            },
            async selectCompendiumEntry(id) {
                await window.CompendiumManager.selectCompendiumEntry(this, id);
            },
            async saveCompendiumEntry() {
                await window.CompendiumManager.saveCompendiumEntry(this);
            },
            addCompTag() {
                window.CompendiumManager.addCompTag(this);
            },
            removeCompTag(index) {
                window.CompendiumManager.removeCompTag(this, index);
            },
            setCompImageFromFile(e) {
                window.CompendiumManager.setCompImageFromFile(this, e);
            },
            confirmRemoveCompImage() {
                window.CompendiumManager.confirmRemoveCompImage(this);
            },
            async deleteCompendiumEntry(id) {
                await window.CompendiumManager.deleteCompendiumEntry(this, id);
            },
            async moveCompendiumEntryUp(id) {
                await window.CompendiumManager.moveCompendiumEntryUp(this, id);
            },
            async moveCompendiumEntryDown(id) {
                await window.CompendiumManager.moveCompendiumEntryDown(this, id);
            },
            async moveCompendiumEntryToCategory(id, newCategory) {
                await window.CompendiumManager.moveCompendiumEntryToCategory(this, id, newCategory);
            },
            // Compendium CSV: download a sheet, or read one back in
            async exportCharactersCsv() {
                await window.CompendiumManager.exportCharactersCsv(this);
            },
            async exportWorldbuildingCsv() {
                await window.CompendiumManager.exportWorldbuildingCsv(this);
            },
            async importCsv(event) {
                const input = event && event.target;
                const file = input && input.files ? input.files[0] : null;
                try {
                    await window.CompendiumManager.importCsv(this, file);
                } finally {
                    if (input) input.value = '';
                }
            },
            // The Import beside a story bible step: it takes the sheet that step
            // writes, so a file for another step is handed back with a word about
            // where it belongs rather than filed under the wrong categories.
            async importStepCsv(event, sheet) {
                const input = event && event.target;
                const file = input && input.files ? input.files[0] : null;
                try {
                    await window.CompendiumManager.importCsv(this, file, { sheet });
                } finally {
                    if (input) input.value = '';
                }
            },
            // Chapter outline CSV: download every chapter, or read an outline back in
            async exportOutlineCsv() {
                await window.OutlineManager.exportOutline(this);
            },
            async importOutlineCsv(event) {
                const input = event && event.target;
                const file = input && input.files ? input.files[0] : null;
                try {
                    await window.OutlineManager.importOutline(this, file);
                } finally {
                    if (input) input.value = '';
                }
            },
            // Story details (synopsis, genre, style) are edited in the Compendium
            // panel and saved onto the project that the prompts read from
            async saveStoryDetails() {
                await window.StoryDetails.save(this);
            },
            storyDetailsCount() {
                const filled = Object.keys(window.StoryDetails.values(this)).length;
                return `${filled} of ${window.StoryDetails.FIELDS.length} filled`;
            },
            // The story bible step behind a Generate button
            storyBibleStepInfo(stepId) {
                return window.StoryBible ? window.StoryBible.step(stepId) : null;
            },
            // A button is live when there is a project, the AI is ready and the
            // notes it reads are written
            storyBibleReady(stepId) {
                const step = this.storyBibleStepInfo(stepId);
                if (!step || !this.currentProject || this.storyBibleBusy || this.aiStatus !== 'ready') return false;
                return window.StoryBible.ready(step, window.StoryDetails.values(this)).ok;
            },
            // What the button does, or what it is waiting for
            storyBibleHint(stepId) {
                const step = this.storyBibleStepInfo(stepId);
                if (!step) return '';
                if (!this.currentProject) return 'Open a project first';
                if (this.aiStatus !== 'ready') return 'AI is not configured yet';
                if (this.storyBibleBusy) return 'Generating…';
                const check = window.StoryBible.ready(step, window.StoryDetails.values(this));
                return check.ok ? step.hint : check.missing;
            },
            async generateStoryBible(stepId) {
                if (!window.StoryBible) return;
                await window.StoryBible.run(this, stepId);
            },
            cancelStoryBible() {
                if (window.StoryBible) window.StoryBible.cancel(this);
            },
            // How many of the entry's sheet columns hold text
            compendiumFilledCount() {
                const fields = (this.currentCompEntry && this.currentCompEntry.fields) || {};
                return this.compendiumFieldNames.filter(name => String(fields[name] || '').trim()).length;
            },
            // A worldbuilding entry shows the columns its Role fills in, so a new
            // Role re-reads the list once the field is left.
            onCompendiumFieldChange(name, event) {
                if (name !== 'Role' || !window.CompendiumCsv || !this.currentCompEntry) return;
                const role = String((event && event.target ? event.target.value : '') || '').trim();
                this.compendiumFieldNames = window.CompendiumCsv.editableFieldNames({
                    ...this.currentCompEntry,
                    fields: { ...(this.currentCompEntry.fields || {}), Role: role }
                });
            },
            // Does an entry match the compendium search box? An entry's text now
            // lives in its per-column fields as well as its body, so both count.
            compEntryMatches(entry, query) {
                const wanted = String(query || '').trim().toLowerCase();
                if (!wanted) return true;
                const text = [entry.title, entry.body, ...Object.values(entry.fields || {})]
                    .filter(Boolean).join('\n').toLowerCase();
                return text.includes(wanted);
            },
            // Compendium unsaved changes guard methods
            closeCompendium() {
                window.CompendiumManager.closeCompendium(this);
            },
            async saveAndProceedCompendium() {
                await window.CompendiumManager.saveAndProceedCompendium(this);
            },
            async discardAndProceedCompendium() {
                await window.CompendiumManager.discardAndProceedCompendium(this);
            },
            cancelCompendiumAction() {
                window.CompendiumManager.cancelCompendiumAction(this);
            },
            updateCompendiumDirtyFlag() {
                window.CompendiumManager.updateCompendiumDirtyFlag(this);
            },

            // Workshop Chat methods (delegated to src/modules/workshop.js)
            async loadWorkshopSessions() { return window.Workshop.loadWorkshopSessions(this); },
            async saveWorkshopSessions() { return window.Workshop.saveWorkshopSessions(this); },
            createWorkshopSession() { return window.Workshop.createWorkshopSession(this); },
            renameWorkshopSession(index) { return window.Workshop.renameWorkshopSession(this, index); },
            async clearWorkshopSession(index) { return window.Workshop.clearWorkshopSession(this, index); },
            exportWorkshopSession(index) { return window.Workshop.exportWorkshopSession(this, index); },
            async deleteWorkshopSession(index) { return window.Workshop.deleteWorkshopSession(this, index); },
            async loadSelectedWorkshopPrompt() { return window.Workshop.loadSelectedWorkshopPrompt(this); },
            saveSelectedWorkshopPrompt() { return window.Workshop.saveSelectedWorkshopPrompt(this); },

            async createPrompt(category) {
                if (window.Prompts && typeof window.Prompts.createPrompt === 'function') {
                    return window.Prompts.createPrompt(this, category);
                }
            },

            openPrompt(id) {
                if (window.Prompts && typeof window.Prompts.openPrompt === 'function') {
                    return window.Prompts.openPrompt(this, id);
                }
            },

            async savePrompt() {
                if (window.Prompts && typeof window.Prompts.savePrompt === 'function') {
                    return window.Prompts.savePrompt(this);
                }
            },

            async deletePrompt(id) {
                if (window.Prompts && typeof window.Prompts.deletePrompt === 'function') {
                    return window.Prompts.deletePrompt(this, id);
                }
            },

            async movePromptUp(id) {
                if (!id || !this.currentProject) return;
                try {
                    if (window.Prompts && typeof window.Prompts.movePromptUp === 'function') {
                        await window.Prompts.movePromptUp(this, id);
                    }
                } catch (e) {
                    console.error('Failed to move prompt up:', e);
                }
            },

            async movePromptDown(id) {
                if (!id || !this.currentProject) return;
                try {
                    if (window.Prompts && typeof window.Prompts.movePromptDown === 'function') {
                        await window.Prompts.movePromptDown(this, id);
                    }
                } catch (e) {
                    console.error('Failed to move prompt down:', e);
                }
            },

            async renamePrompt(id) {
                if (!id) return;
                try {
                    if (window.Prompts && typeof window.Prompts.renamePrompt === 'function') {
                        await window.Prompts.renamePrompt(this, id);
                    }
                } catch (e) {
                    console.error('Failed to rename prompt:', e);
                }
            },

            async exportPrompts() {
                if (window.Prompts && typeof window.Prompts.exportPrompts === 'function') {
                    await window.Prompts.exportPrompts(this);
                }
            },

            async importPrompts(fileInput) {
                if (window.Prompts && typeof window.Prompts.importPrompts === 'function') {
                    await window.Prompts.importPrompts(this, fileInput);
                }
            },

            // Scene & Chapter Management
            async loadChapters() {
                const projectId = this.currentProject.id;
                // The chapters, their scenes and the prose of every scene arrive
                // together: asking for them chapter by chapter and scene by scene
                // cost one request each (see src/modules/project-data.js).
                const { chapters, scenes, content } = await window.ProjectData.tree(projectId);
                const scenesOfChapter = window.ProjectData.byChapter(chapters, scenes);

                this.chapters = chapters;
                this.scenes = [];
                for (let ch of this.chapters) {
                    const scenesForChapter = scenesOfChapter.get(String(ch.id)) || [];

                    for (let s of scenesForChapter) {
                        const row = content.get(String(s.id));
                        s.wordCount = row ? row.wordCount : 0;
                        // load persisted generation options into scene if present
                        s.povCharacter = s.povCharacter || s.povCharacter === '' ? s.povCharacter : '';
                        s.pov = s.pov || s.pov === '' ? s.pov : '3rd person limited';
                        s.tense = s.tense || s.tense === '' ? s.tense : 'past';
                        // (debug log removed)
                    }

                    // attach scenes array to chapter for UI
                    ch.scenes = scenesForChapter;
                    ch.expanded = ch.expanded ?? true;

                    // add to flattened scenes list
                    this.scenes.push(...scenesForChapter);
                }

                // If there are no chapters, create a default one and migrate orphan scenes
                if (this.chapters.length === 0) {
                    const chapter = {
                        id: Date.now().toString() + '-c',
                        projectId: this.currentProject.id,
                        title: 'Chapter 1',
                        order: 0,
                        created: new Date(),
                        modified: new Date()
                    };
                    await db.chapters.add(chapter);

                    // Move any existing scenes (which lack chapterId) into this chapter
                    try {
                        const orphanScenes = await db.scenes.where('projectId').equals(this.currentProject.id).filter(s => !s.chapterId).toArray();
                        for (const s of orphanScenes) {
                            await db.scenes.update(s.id, { chapterId: chapter.id });
                        }
                    } catch (e) {
                        console.warn('Failed to migrate orphan scenes into default chapter:', e);
                    }

                    await this.loadChapters();
                    return;
                }

                // Set currentChapter to first if none
                if (!this.currentChapter) this.currentChapter = this.chapters[0];

                // Debug: dump scenes for current project so we can inspect summary fields after load
                // (debug dump removed)
            },

            async createScene() {
                await window.SceneManager.createScene(this, this.newSceneName);
            },

            openNewSceneModal() {
                window.SceneManager.openNewSceneModal(this);
            },

            openNewChapterModal() {
                window.ChapterManager.openNewChapterModal(this);
            },

            async createChapter() {
                await window.ChapterManager.createChapter(this, this.newChapterName);
            },

            async loadScene(sceneId) {
                await window.SceneManager.loadScene(this, sceneId);
                // Another scene is another prompt, so whatever beat is in the box
                // is measured against the scene now on screen.
                this.schedulePromptSize();
                // The scene is what the suggestions lean on: its POV and its tags.
                this.scheduleBeatSuggestions();
                // Notes read from another scene are notes about prose that is no
                // longer on screen.
                this.feedbackNotes = [];
                if (this.showDraftFeedback) await this.refreshFeedbackPreview();
                // Cards were for the other scene's beat, and the beat the writer
                // had before clicking one belongs to it too.
                if (this.brainstormBusy && window.BeatBrainstorm) window.BeatBrainstorm.cancel(this);
                this.brainstormCards = [];
                this.brainstormPrevious = '';
                this.brainstormStatus = '';
            },

            async moveSceneToChapter(sceneId, targetChapterId) {
                await window.SceneManager.moveSceneToChapter(this, sceneId, targetChapterId);
            },

            async moveSceneUp(sceneId) {
                await window.SceneManager.moveSceneUp(this, sceneId);
            },

            async moveSceneDown(sceneId) {
                await window.SceneManager.moveSceneDown(this, sceneId);
            },

            async deleteScene(sceneId) {
                await window.SceneManager.deleteScene(this, sceneId);
            },

            async moveChapterUp(chapterId) {
                await window.ChapterManager.moveChapterUp(this, chapterId);
            },

            async moveChapterDown(chapterId) {
                await window.ChapterManager.moveChapterDown(this, chapterId);
            },

            async deleteChapter(chapterId) {
                await window.ChapterManager.deleteChapter(this, chapterId);
            },

            openRenameChapterModal(chapterId) {
                const chapter = this.chapters.find(c => c.id === chapterId);
                if (chapter) {
                    this.renameChapterId = chapterId;
                    this.renameChapterName = chapter.title;
                    this.showRenameChapterModal = true;
                }
            },

            async renameChapter() {
                if (!this.renameChapterId || !this.renameChapterName.trim()) return;
                try {
                    await db.chapters.update(this.renameChapterId, {
                        title: this.renameChapterName.trim(),
                        modified: new Date()
                    });
                    await this.loadChapters();
                    this.showRenameChapterModal = false;
                    this.renameChapterId = null;
                    this.renameChapterName = '';
                } catch (e) {
                    console.error('Failed to rename chapter:', e);
                    alert('Failed to rename chapter');
                }
            },

            openRenameSceneModal(sceneId) {
                const scene = this.scenes.find(s => s.id === sceneId);
                if (scene) {
                    this.renameSceneId = sceneId;
                    this.renameSceneName = scene.title;
                    this.showRenameSceneModal = true;
                }
            },

            async renameScene() {
                if (!this.renameSceneId || !this.renameSceneName.trim()) return;
                try {
                    await db.scenes.update(this.renameSceneId, {
                        title: this.renameSceneName.trim(),
                        modified: new Date()
                    });
                    await this.loadChapters();
                    this.showRenameSceneModal = false;
                    this.renameSceneId = null;
                    this.renameSceneName = '';
                } catch (e) {
                    console.error('Failed to rename scene:', e);
                    alert('Failed to rename scene');
                }
            },

            // Editor
            onEditorChange(e) {
                // Content automatically updated via x-model
                this.saveStatus = 'Unsaved';
                clearTimeout(this.saveTimeout);
                this.saveTimeout = setTimeout(() => {
                    this.saveScene({ autosave: true });
                }, 2000);
            },

            // Handle paste events
            handlePaste(e) {
                // Default paste behavior is fine for textarea
            },

            // Convert Markdown to HTML for preview
            markdownToHtml(text) {
                if (!text) return '';

                // Store code blocks to prevent processing their contents
                const codeBlocks = [];
                let html = text;

                // Extract fenced code blocks (```language\ncode\n```)
                html = html.replace(/```(\w*)\n?([\s\S]*?)```/g, (match, lang, code) => {
                    const idx = codeBlocks.length;
                    // Escape HTML in code blocks
                    const escapedCode = code
                        .replace(/&/g, '&amp;')
                        .replace(/</g, '&lt;')
                        .replace(/>/g, '&gt;')
                        .replace(/"/g, '&quot;');
                    codeBlocks.push(`<pre class="md-code-block"><code class="language-${lang || 'text'}">${escapedCode}</code></pre>`);
                    return `__CODE_BLOCK_${idx}__`;
                });

                // Extract inline code (`code`)
                html = html.replace(/`([^`]+)`/g, (match, code) => {
                    const escapedCode = code
                        .replace(/&/g, '&amp;')
                        .replace(/</g, '&lt;')
                        .replace(/>/g, '&gt;');
                    return `<code class="md-inline-code">${escapedCode}</code>`;
                });

                html = html
                    // Headers (must be processed before paragraphs)
                    .replace(/^### (.*$)/gim, '<h3>$1</h3>')
                    .replace(/^## (.*$)/gim, '<h2>$1</h2>')
                    .replace(/^# (.*$)/gim, '<h1>$1</h1>')
                    // Horizontal rules
                    .replace(/^---+$/gim, '<hr>')
                    .replace(/^\*\*\*+$/gim, '<hr>')
                    // Blockquotes (must be before paragraphs)
                    .replace(/^> (.+$)/gim, '<blockquote>$1</blockquote>')
                    // Unordered lists (basic support)
                    .replace(/^[\-\*] (.+$)/gim, '<li class="md-ul">$1</li>')
                    // Ordered lists (basic support)
                    .replace(/^\d+\. (.+$)/gim, '<li class="md-ol">$1</li>')
                    // Bold (process before paragraphs)
                    .replace(/\*\*(.+?)\*\*/g, '<strong>$1</strong>')
                    // Italic (process before paragraphs)
                    .replace(/\*(.+?)\*/g, '<em>$1</em>')
                    // Strikethrough (process before paragraphs)
                    .replace(/~~(.+?)~~/g, '<del>$1</del>')
                    // Links [text](url)
                    .replace(/\[([^\]]+)\]\(([^)]+)\)/g, '<a href="$2" target="_blank" rel="noopener">$1</a>')
                    // Convert double line breaks to paragraph breaks
                    .replace(/\n\n+/g, '</p><p>')
                    // Convert single line breaks to <br>
                    .replace(/\n/g, '<br>');

                // Wrap consecutive list items in ul/ol tags
                html = html.replace(/(<li class="md-ul">.+?<\/li>(?:<br>)?)+/g, (match) => {
                    const items = match.replace(/<br>/g, '');
                    return `<ul>${items}</ul>`;
                });
                html = html.replace(/(<li class="md-ol">.+?<\/li>(?:<br>)?)+/g, (match) => {
                    const items = match.replace(/<br>/g, '');
                    return `<ol>${items}</ol>`;
                });
                // Clean up list item classes
                html = html.replace(/ class="md-ul"/g, '').replace(/ class="md-ol"/g, '');

                // Restore code blocks
                codeBlocks.forEach((block, idx) => {
                    html = html.replace(`__CODE_BLOCK_${idx}__`, block);
                });

                // Wrap in paragraphs if not already wrapped in block elements
                if (!html.startsWith('<h') && !html.startsWith('<blockquote>') && !html.startsWith('<pre') && !html.startsWith('<ul') && !html.startsWith('<ol')) {
                    html = `<p>${html}</p>`;
                }

                const template = document.createElement('template');
                template.innerHTML = html;
                const allowed = new Set(['H1', 'H2', 'H3', 'HR', 'BLOCKQUOTE', 'LI', 'UL', 'OL',
                    'STRONG', 'EM', 'DEL', 'A', 'P', 'BR', 'PRE', 'CODE']);
                for (const element of template.content.querySelectorAll('*')) {
                    if (!allowed.has(element.tagName) || element.namespaceURI !== 'http://www.w3.org/1999/xhtml') {
                        element.remove();
                        continue;
                    }
                    const href = element.getAttribute('href');
                    const className = element.getAttribute('class') || '';
                    for (const attribute of [...element.attributes]) element.removeAttribute(attribute.name);
                    if (element.tagName === 'A' && href) {
                        try {
                            const url = new URL(href, 'https://writingway.invalid/');
                            if (/^(https?:|mailto:)$/.test(url.protocol)) {
                                element.setAttribute('href', href);
                                element.setAttribute('target', '_blank');
                                element.setAttribute('rel', 'noopener noreferrer');
                            }
                        } catch { /* Keep the label of invalid links */ }
                    }
                    if ((element.tagName === 'PRE' && className === 'md-code-block') ||
                        (element.tagName === 'CODE' && /^(md-inline-code|language-\w+)$/.test(className))) {
                        element.className = className;
                    }
                }
                return template.innerHTML;
            },        // Apply Markdown formatting to selected text in textarea
            applyFormatting(format) {
                const editor = document.querySelector('.editor-textarea');
                if (!editor || !this.currentScene) return;

                const start = editor.selectionStart;
                const end = editor.selectionEnd;
                const selectedText = editor.value.substring(start, end);

                if (!selectedText) {
                    // No selection, just return
                    return;
                }

                let replacement = '';

                switch (format) {
                    case 'bold':
                        replacement = `**${selectedText}**`;
                        break;
                    case 'italic':
                        replacement = `*${selectedText}*`;
                        break;
                    case 'underline':
                        // Markdown doesn't have native underline, use HTML
                        replacement = `<u>${selectedText}</u>`;
                        break;
                    case 'strikethrough':
                        replacement = `~~${selectedText}~~`;
                        break;
                    case 'heading':
                        // Add heading at start of line
                        replacement = `## ${selectedText}`;
                        break;
                    case 'quote':
                        // Add blockquote
                        replacement = `> ${selectedText}`;
                        break;
                    default:
                        return;
                }

                // Replace selected text with formatted version
                const newContent =
                    editor.value.substring(0, start) +
                    replacement +
                    editor.value.substring(end);

                this.currentScene.content = newContent;

                // Set cursor position after the inserted text
                this.$nextTick(() => {
                    editor.focus();
                    editor.selectionStart = start + replacement.length;
                    editor.selectionEnd = start + replacement.length;
                });

                // Trigger save
                this.saveStatus = 'Unsaved';
                clearTimeout(this.saveTimeout);
                this.saveTimeout = setTimeout(() => {
                    this.saveScene({ autosave: true });
                }, 2000);
            },

            // Beat quick-search handlers: detect @tokens (compendium) and #tokens (scenes)
            async onBeatInput(e) {
                await window.BeatMentions.onBeatInput(this, e);
                // The beat is part of the prompt, so the size line follows it.
                this.schedulePromptSize();
                // And it is what the suggestions are read from.
                this.scheduleBeatSuggestions();
            },

            async handleSceneSearch(query) {
                await window.BeatMentions.handleSceneSearch(this, query);
            },

            onBeatKey(e) {
                window.BeatMentions.onBeatKey(this, e);
            },

            selectQuickMatch(item) {
                window.BeatMentions.selectQuickMatch(this, item);
            },

            selectSceneMatch(scene) {
                window.BeatMentions.selectSceneMatch(this, scene);
            },

            // Parse beatInput for @[Title] mentions and return resolved compendium rows
            async resolveCompendiumEntriesFromBeat(beatText) {
                return window.ContextPanel ? await window.ContextPanel.resolveCompendiumEntriesFromBeat(this, beatText) : [];
            },

            // Parse beatInput for #[Title] mentions and return resolved scene summaries
            async resolveSceneSummariesFromBeat(beatText) {
                return window.ContextPanel ? await window.ContextPanel.resolveSceneSummariesFromBeat(this, beatText) : [];
            },



            // What the beat panel says about AI, so a button that cannot run is
            // never simply dead: the reason is on screen, with the one place that
            // fixes it beside it.
            beatReadyText() {
                if (this.aiKeyMissing) {
                    return `No API key for ${this.providerLabel(this.aiProvider)} is set on this ` +
                        'deployment. Add your own key in AI Settings to write here.';
                }
                if (this.aiStatus === 'ready') return 'AI is ready. The open scene is what the prompt carries.';
                if (this.aiStatus === 'loading') return 'Connecting to the model…';
                if (this.aiStatus === 'error') return 'The model could not be reached. Check AI Settings.';
                return 'AI is not set up yet: generation needs an API key. Add one in AI Settings.';
            },

            // A provider's name as a writer reads it ("Anthropic", not "anthropic").
            providerLabel(provider) {
                const names = window.AISettings && window.AISettings.PROVIDER_NAMES;
                return (names && names[provider]) || provider || 'this provider';
            },

            beatReadyTone() {
                if (this.aiKeyMissing) return 'warn';
                if (this.aiStatus === 'ready') return 'ok';
                if (this.aiStatus === 'loading') return 'wait';
                return 'warn';
            },

            // Whether that line should carry the way to fix it
            beatNeedsSetup() {
                return this.aiKeyMissing
                    || this.aiStatus === 'not-configured'
                    || this.aiStatus === 'error';
            },

            // Show the exact prompt that will be sent to the LLM for the current
            // beat: how big it is, what each part of it costs, and the text itself.
            // This honors POV, tense, selected prose prompt, and scene context, so
            // what the writer reads here is what goes out.
            async previewPrompt() {
                if (!this.beatInput) {
                    this.generationError = 'Write what happens next in the beat box, then preview the prompt.';
                    return;
                }

                try {
                    const prompt = await window.Generation.buildBeatPrompt(
                        this, this.beatInput, this.currentScene?.content || '', true
                    );
                    this.promptPreview = this.readPromptPreview(prompt);
                    this.promptPreviewCopied = false;
                    this.showPromptPreview = true;
                } catch (e) {
                    console.error('previewPrompt error', e);
                    this.generationError = 'Could not build the prompt preview: ' +
                        ((e && e.message) || 'unknown error');
                }
            },

            closePromptPreview() {
                this.showPromptPreview = false;
                this.promptPreview = null;
                this.promptPreviewCopied = false;
            },

            // The preview panel's own copy of a prompt: the size line, a row per
            // part, and the text as the model receives it.
            readPromptPreview(prompt) {
                const budgets = window.ContextBudget || null;
                const report = budgets ? (prompt.budget || budgets.report(prompt.blocks)) : null;
                const info = prompt.proseInfo || {};
                const rows = report ? report.blocks.map(block => ({
                    label: block.label,
                    kind: block.trimmable ? 'reference' : 'request',
                    state: block.included ? 'sent' : 'left out',
                    words: block.words.toLocaleString('en-US'),
                    tokens: block.tokens.toLocaleString('en-US'),
                    share: `${Math.round(block.share * 100)}%`
                })) : [];
                return {
                    tone: !report ? 'ok' : (!report.fits ? 'over' : (report.trimmed ? 'trimmed' : 'ok')),
                    size: report ? budgets.summaryText(report) : '',
                    rows,
                    total: report ? `${report.tokens.toLocaleString('en-US')} tokens` : '',
                    limit: report ? `${report.limit.toLocaleString('en-US')} tokens` : '',
                    prose: info.id
                        ? `Prose prompt ${info.id} (${info.source || 'none'})`
                        : `Default prose prompt (${info.source || 'none'})`,
                    // Where the number in the size line came from: the model's own
                    // window, or the writer's setting. See src/modules/model-budgets.js.
                    budget: window.ModelBudgets && prompt.budgetInfo
                        ? window.ModelBudgets.previewText(prompt.budgetInfo)
                        : '',
                    dropped: report && report.dropped.length
                        ? `Left out to fit the budget: ${budgets.droppedText(report)}.`
                        : '',
                    text: (prompt.messages || [])
                        .map(message => `${message.role === 'system' ? 'SYSTEM' : 'USER'}:\n${message.content}`)
                        .join('\n\n')
                };
            },

            // Copy the prompt the panel is showing, falling back to a hidden
            // textarea where the clipboard API is unavailable.
            async copyPromptPreview() {
                const text = (this.promptPreview && this.promptPreview.text) || '';
                if (!text) return;
                let copied = false;
                try {
                    await navigator.clipboard.writeText(text);
                    copied = true;
                } catch (e) {
                    copied = false;
                }
                if (!copied) {
                    const holder = document.createElement('textarea');
                    holder.value = text;
                    holder.style.position = 'fixed';
                    holder.style.opacity = '0';
                    document.body.appendChild(holder);
                    holder.select();
                    try {
                        copied = document.execCommand('copy');
                    } catch (e) {
                        copied = false;
                    }
                    holder.remove();
                }
                this.promptPreviewCopied = copied;
                setTimeout(() => { this.promptPreviewCopied = false; }, 1400);
            },

            // The line beside the beat input: how big this beat's prompt is.
            // Measuring builds the same prompt the button sends, so it waits for
            // the writer to stop typing, and is skipped while one is being written.
            schedulePromptSize() {
                clearTimeout(this.promptSizeTimer);
                this.promptSizeTimer = null;
                if (!this.beatInput || !this.currentScene || this.aiStatus !== 'ready'
                    || this.isGenerating || this.chapterDraftBusy) {
                    this.promptSize = null;
                    this.promptSizeText = '';
                    this.promptSizeBusy = false;
                    return;
                }
                this.promptSizeBusy = true;
                this.promptSizeTimer = setTimeout(() => { this.measurePromptSize(); }, 600);
            },

            async measurePromptSize() {
                this.promptSizeTimer = null;
                const beat = this.beatInput;
                if (!beat || !this.currentScene || !window.Generation) {
                    this.promptSize = null;
                    this.promptSizeText = '';
                    this.promptSizeBusy = false;
                    return;
                }
                try {
                    const prompt = await window.Generation.buildBeatPrompt(
                        this, beat, this.currentScene.content || '', true
                    );
                    // The writer may have typed on while this ran; their next
                    // keystroke schedules its own measurement.
                    if (this.beatInput !== beat) return;
                    this.promptSize = prompt.budget || null;
                    this.promptSizeText = prompt.budget && window.ContextBudget
                        ? window.ContextBudget.summaryText(prompt.budget) : '';
                } catch (e) {
                    console.warn('Could not measure the prompt:', e);
                    this.promptSize = null;
                    this.promptSizeText = '';
                } finally {
                    this.promptSizeBusy = false;
                }
            },

            // Whether the size line warns: over the budget, or trimmed to fit it.
            promptSizeTone() {
                const size = this.promptSize;
                if (!size) return 'ok';
                if (!size.fits) return 'over';
                if (size.trimmed) return 'trimmed';
                return 'ok';
            },

            // The budget a beat's prompt is sized against, and where the number came
            // from: prose prompts belong to the writing feature, so its model is the
            // one whose window counts. See src/modules/model-budgets.js.
            budgetInfo() {
                if (!window.ModelBudgets) return null;
                return window.ModelBudgets.forTask(this, 'writing', {
                    manual: this.promptBudget, follow: this.followModelBudget !== false
                });
            },

            budgetLine() {
                const info = this.budgetInfo();
                return info ? window.ModelBudgets.lineText(info) : '';
            },

            // Whether the budget is the model's to set: while it follows a model
            // whose window is known, the number the writer sets is not in use, so
            // it is not on screen.
            budgetFollowsModel() {
                const info = this.budgetInfo();
                return !!(info && info.follows && info.window);
            },

            // The budget and the trim switch change how prompts are sized, so the
            // settings are saved and the current beat measured again.
            onPromptBudgetChange() {
                this.saveGenerationParams();
                this.schedulePromptSize();
            },

            // What this beat probably needs but does not name, for the Context
            // Panel to offer. See src/modules/beat-suggestions.js.
            scheduleBeatSuggestions() {
                clearTimeout(this.beatSuggestionsTimer);
                this.beatSuggestionsTimer = null;
                // The suggestions are only shown in the Context Panel, so they are
                // only worked out while it is open.
                if (!this.showContextPanel || !this.currentScene) {
                    this.beatSuggestions = [];
                    this.beatSuggestionsBusy = false;
                    return;
                }
                this.beatSuggestionsBusy = true;
                this.beatSuggestionsTimer = setTimeout(() => { this.refreshBeatSuggestions(); }, 600);
            },

            async refreshBeatSuggestions() {
                this.beatSuggestionsTimer = null;
                if (!window.BeatSuggestions || !this.currentScene) {
                    this.beatSuggestions = [];
                    this.beatSuggestionsBusy = false;
                    return [];
                }
                try {
                    this.beatSuggestions = await window.BeatSuggestions.suggest(this, this.beatInput);
                } catch (e) {
                    console.warn('Could not work out what this beat needs:', e);
                    this.beatSuggestions = [];
                } finally {
                    this.beatSuggestionsBusy = false;
                }
                return this.beatSuggestions;
            },

            // One click, one piece of context in the prompt.
            includeSuggestion(item) {
                if (!item || !window.BeatSuggestions) return;
                window.BeatSuggestions.include(this, item);
                this.beatSuggestions = this.beatSuggestions
                    .filter(other => !(other.id === item.id && other.kind === item.kind));
            },

            includeAllSuggestions() {
                for (const item of this.beatSuggestions.slice()) this.includeSuggestion(item);
            },

            // The feedback panel: notes on the scene on screen, or on its whole
            // chapter, against the checklist the writer chooses.
            // See src/modules/draft-feedback.js.

            // Everything that can be looked for, for the checklist.
            feedbackAspectList() {
                return window.DraftFeedback ? window.DraftFeedback.ASPECTS : [];
            },

            // The sets of them that can be taken in one click: the passes an editor
            // runs over a draft, and the lenses a reader reads it through.
            feedbackPassList() {
                return window.DraftFeedback ? window.DraftFeedback.PASSES : [];
            },

            // A pass sets what is looked for; the writer can still tick a single
            // aspect on afterwards.
            applyFeedbackPass(id) {
                if (!window.DraftFeedback) return;
                this.feedbackAspects = window.DraftFeedback.passAspects(id);
                this.saveGenerationParams();
            },

            feedbackPassOn(id) {
                return window.DraftFeedback
                    ? window.DraftFeedback.passOn(id, this.feedbackAspects || [])
                    : false;
            },

            // The checklist starts with everything switched on, until the writer
            // says otherwise.
            initFeedbackAspects() {
                if (this.feedbackAspects === null) {
                    this.feedbackAspects = window.DraftFeedback ? window.DraftFeedback.allAspects() : [];
                }
            },

            async openDraftFeedback() {
                this.initFeedbackAspects();
                this.showDraftFeedback = true;
                await this.refreshFeedbackPreview();
            },

            // Closing the panel stops a read in flight: the notes are about the page
            // the writer is looking at, and they have left it.
            closeDraftFeedback() {
                if (this.feedbackBusy && window.DraftFeedback) window.DraftFeedback.cancel(this);
                this.showDraftFeedback = false;
            },

            async setFeedbackScope(scope) {
                this.feedbackScope = scope === 'chapter' ? 'chapter' : 'scene';
                this.saveGenerationParams();
                await this.refreshFeedbackPreview();
            },

            toggleFeedbackAspect(id) {
                this.initFeedbackAspects();
                const chosen = this.feedbackAspects || [];
                this.feedbackAspects = chosen.includes(id)
                    ? chosen.filter(item => item !== id)
                    : [...chosen, id];
                this.saveGenerationParams();
            },

            // What a run would read, said before it starts rather than after.
            async refreshFeedbackPreview() {
                this.feedbackPreviewText = '';
                if (!window.DraftFeedback || !this.currentScene) return '';
                try {
                    const read = await window.DraftFeedback.readDraft(this, this.feedbackScope);
                    this.feedbackPreviewText = window.DraftFeedback.previewText(read);
                } catch (e) {
                    console.warn('Could not read the draft for the feedback panel:', e);
                }
                return this.feedbackPreviewText;
            },

            async runDraftFeedback() {
                if (!window.DraftFeedback) return '';
                return window.DraftFeedback.run(this);
            },

            cancelDraftFeedback() {
                if (window.DraftFeedback) window.DraftFeedback.cancel(this);
            },

            // The notes as one piece of text, the way the prompt preview copies.
            async copyDraftFeedback() {
                if (!this.feedbackNotes.length || !window.DraftFeedback) return;
                const body = window.DraftFeedback.notesText(this.feedbackNotes, {
                    label: this.feedbackSource,
                    truncated: this.feedbackTruncated,
                    characters: this.feedbackCharacters
                });
                let copied = false;
                try {
                    await navigator.clipboard.writeText(body);
                    copied = true;
                } catch (e) {
                    copied = false;
                }
                if (!copied) {
                    const holder = document.createElement('textarea');
                    holder.value = body;
                    holder.style.position = 'fixed';
                    holder.style.opacity = '0';
                    document.body.appendChild(holder);
                    holder.select();
                    try {
                        copied = document.execCommand('copy');
                    } catch (e) {
                        copied = false;
                    }
                    holder.remove();
                }
                this.feedbackCopied = copied;
                clearTimeout(this.feedbackCopiedTimer);
                this.feedbackCopiedTimer = setTimeout(() => { this.feedbackCopied = false; }, 1400);
            },

            // ---------------------------------------------------- brainstorm cards
            // A few different things that could happen next, to pick from instead
            // of the beat already in the box. See src/modules/beat-brainstorm.js.

            async openBrainstorm() {
                if (!window.BeatBrainstorm) return '';
                this.showBrainstorm = true;
                // Cards already on screen are about the beat in the box. Nothing
                // on screen means the writer is asking for the first time.
                if (!this.brainstormCards.length && !this.brainstormBusy) {
                    return window.BeatBrainstorm.run(this);
                }
                return '';
            },

            // Hiding the strip keeps the cards: the button brings them back.
            closeBrainstorm() {
                if (this.brainstormBusy && window.BeatBrainstorm) window.BeatBrainstorm.cancel(this);
                this.showBrainstorm = false;
            },

            // Cancelling keeps the strip: the cards that already arrived are still
            // worth reading.
            cancelBrainstorm() {
                if (window.BeatBrainstorm) window.BeatBrainstorm.cancel(this);
            },

            async runBrainstorm() {
                if (!window.BeatBrainstorm) return '';
                return window.BeatBrainstorm.run(this);
            },

            async setBrainstormCount(value) {
                this.brainstormCount = window.BeatBrainstorm
                    ? window.BeatBrainstorm.chosenCount(this, value)
                    : 3;
                this.saveGenerationParams();
            },

            // Clicking a card puts it in the beat box, and the beat that was there
            // is kept so it can be put back.
            useBrainstormCard(card) {
                if (window.BeatBrainstorm) window.BeatBrainstorm.use(this, card);
            },

            // Whether a card is the one in the beat box now, so the strip can say so
            // without keeping a second copy of the answer.
            brainstormCardInBeat(card) {
                return !!window.BeatBrainstorm && window.BeatBrainstorm.isUsed(this, card);
            },

            restoreBrainstormBeat() {
                if (window.BeatBrainstorm) window.BeatBrainstorm.restore(this);
            },

            // Resolve the prose prompt content by id: check in-memory prompts then fall back to DB read.
            async resolveProsePromptText() {
                try {
                    if (this.selectedProsePromptId) {
                        let p = (this.prompts || []).find(x => x.id === this.selectedProsePromptId && x.category === 'prose');
                        if (!p) {
                            try { p = await db.prompts.get(this.selectedProsePromptId); } catch (e) { p = null; }
                        }
                        if (p && p.content) return p.content;
                    }
                } catch (e) {
                    // ignore and fallthrough
                }

                if (this.currentPrompt && this.currentPrompt.content) return this.currentPrompt.content;
                return null;
            },

            // More detailed resolver that returns the prompt text, id and source (memory/db/current/none)
            async resolveProsePromptInfo() {
                return window.ContextPanel ? await window.ContextPanel.resolveProsePromptInfo(this) : { id: null, text: null, source: 'none' };
            },

            async saveScene(options) {
                return window.Save.saveScene(this, options);
            },

            acceptGeneration() {
                window.Generation.clearResult(this);
            },

            async retryGeneration() {
                return window.Generation.retry(this);
            },

            async discardGeneration() {
                return window.Generation.discard(this);
            },

            cancelGeneration() {
                window.Generation.cancel(this);
            },

            countWords(text) {
                return window.Editor ? window.Editor.countWords(text) : 0;
            },

            // Insert special character at cursor position in editor
            insertSpecialChar(char) {
                if (window.Editor) window.Editor.insertSpecialChar(this, char);
            },

            // Handle auto-replacement of -- to em dash
            handleAutoReplace(event) {
                if (window.Editor) window.Editor.handleAutoReplace(this, event);
            },

            // AI Generation
            async loadPromptHistory() {
                if (window.Generation && typeof window.Generation.loadPromptHistory === 'function') {
                    return window.Generation.loadPromptHistory(this);
                }
                // fallback (legacy)
                if (!this.currentProject) {
                    this.promptHistoryList = [];
                    return;
                }
                try {
                    const history = await db.promptHistory
                        .where('projectId')
                        .equals(this.currentProject.id)
                        .reverse()
                        .sortBy('timestamp');
                    this.promptHistoryList = history;
                } catch (e) {
                    console.error('Failed to load prompt history:', e);
                    this.promptHistoryList = [];
                }
            },

            // Build context from context panel settings
            async buildContextFromPanel() {
                return window.ContextPanel ? await window.ContextPanel.buildContextFromPanel(this) : { compendiumEntries: [], sceneSummaries: [] };
            },

            async generateFromBeat() {
                if (window.Generation && typeof window.Generation.generateFromBeat === 'function') {
                    return window.Generation.generateFromBeat(this);
                }
                // fallback: do nothing
            },



            // Normalize chapter and scene order fields to be consecutive integers.
            async normalizeAllOrders() {
                if (window.DBUtils && typeof window.DBUtils.normalizeAllOrders === 'function') {
                    return window.DBUtils.normalizeAllOrders(this);
                }

                // Fallback: if DBUtils is not available, perform local normalization
                if (!this.currentProject) return;
                const chs = await db.chapters.where('projectId').equals(this.currentProject.id).sortBy('order');
                for (let i = 0; i < chs.length; i++) {
                    if (chs[i].order !== i) {
                        try { await db.chapters.update(chs[i].id, { order: i }); } catch (e) { }
                    }
                }
                for (let ch of chs) {
                    const scenes = await db.scenes.where('projectId').equals(this.currentProject.id).and(s => s.chapterId === ch.id).sortBy('order');
                    for (let j = 0; j < scenes.length; j++) {
                        if (scenes[j].order !== j) {
                            try { await db.scenes.update(scenes[j].id, { order: j }); } catch (e) { }
                        }
                    }
                }
                await this.loadChapters();
            },

            // ========== Backup Methods ==========

            backupProviderName(provider = this.backupProvider) {
                if (window.BackupManager && typeof window.BackupManager.providerLabel === 'function') {
                    return window.BackupManager.providerLabel(provider);
                }
                return provider || 'Backup';
            },

            backupProviderIsAvailable(provider = this.backupProvider) {
                return provider === 'github' || provider === 'local';
            },

            backupProviderRequiresGitHubToken() {
                return this.backupProvider === 'github';
            },

            backupNeedsAttention() {
                if (!this.backupEnabled) return true;
                if (!this.backupProviderIsAvailable()) return true;
                if (this.backupProvider === 'github' && !this.githubToken) return true;
                return false;
            },

            backupWarningMessage() {
                if (!this.backupEnabled) {
                    return 'Automatic backup is off. Your work is saved to the database; turn on automatic backup to keep a second copy.';
                }
                if (!this.backupProviderIsAvailable()) {
                    return `${this.backupProviderName()} backup is not available yet.`;
                }
                if (this.backupProvider === 'github' && !this.githubToken) {
                    return 'GitHub backup is enabled, but no token is configured yet.';
                }
                return '';
            },

            async openBackupSettings() {
                this.showBackupSettings = true;
            },

            async closeBackupSettings() {
                this.showBackupSettings = false;
            },

            async saveBackupSettings() {
                if (!this.backupProviderIsAvailable()) {
                    this.backupEnabled = false;
                    this.backupStatus = `${this.backupProviderName()} is coming soon`;
                    if (window.BackupManager) {
                        window.BackupManager.stopAutoBackup();
                        window.BackupManager.saveBackupSettings(this);
                    }
                    alert(`${this.backupProviderName()} backup is not implemented yet.`);
                    return;
                }

                if (this.backupProviderRequiresGitHubToken() && !this.githubToken) {
                    this.backupStatus = 'GitHub token required';
                    alert('Please enter a GitHub token for GitHub Gist backups.');
                    return;
                }

                if (this.backupProviderRequiresGitHubToken() && this.githubToken) {
                    this.backupStatus = 'Validating token...';
                    const result = await window.BackupManager.validateGitHubToken(this.githubToken);

                    if (!result.valid) {
                        alert('Invalid GitHub token: ' + result.error);
                        this.backupStatus = 'Token invalid';
                        return;
                    }

                    this.githubUsername = result.username;
                }

                if (this.backupProvider !== 'github') {
                    this.githubUsername = '';
                }

                window.BackupManager.saveBackupSettings(this);

                if (window.BackupManager.isAutoBackupReady(this)) {
                    window.BackupManager.startAutoBackup(this);
                    this.backupStatus = `Auto-backup enabled: ${this.backupProviderName()}`;
                } else {
                    window.BackupManager.stopAutoBackup();
                    this.backupStatus = 'Auto-backup disabled';
                }

                this.showBackupSettings = false;
            },

            async backupNow() {
                if (!window.BackupManager.canBackup(this)) {
                    alert(`Please configure ${this.backupProviderName()} backup and select a project first.`);
                    return;
                }

                if (!await window.Save.flush(this)) return;
                this.backupStatus = `Backing up to ${this.backupProviderName()}...`;
                const result = await window.BackupManager.backupNow(this);

                if (result.success) {
                    this.lastBackupTime = new Date();
                    this.backupStatus = `Backed up to ${this.backupProviderName()}`;
                    window.BackupManager.saveBackupSettings(this);
                    alert(`Backup successful: ${this.backupProviderName()}`);
                } else {
                    this.backupStatus = 'Backup failed';
                    alert('Backup failed: ' + result.error);
                }
            },

            async openRestoreModal() {
                if (!window.BackupManager.canRestore(this)) {
                    alert(`No restorable ${this.backupProviderName()} backups are configured for this project.`);
                    return;
                }

                this.backupStatus = 'Loading backups...';
                const result = await window.BackupManager.listBackups(this);

                if (result.success) {
                    this.backupList = result.backups;
                    this.showRestoreModal = true;
                    this.backupStatus = '';
                } else {
                    alert('Failed to load backups: ' + result.error);
                    this.backupStatus = 'Failed to load';
                }
            },

            async closeRestoreModal() {
                this.showRestoreModal = false;
                this.backupList = [];
            },

            async restoreBackup(backupRef) {
                if (!confirm('This will replace your current project with the backup. Continue?')) {
                    return;
                }

                this.backupStatus = 'Restoring...';
                const result = await window.BackupManager.restoreBackup(this, backupRef);

                if (result.success) {
                    this.backupStatus = 'Restored';
                    alert(`${this.backupProviderName()} backup restored successfully!`);
                    this.showRestoreModal = false;
                    this.backupList = [];
                } else {
                    this.backupStatus = 'Restore failed';
                    alert('Restore failed: ' + result.error);
                }
            }
        }; // End of app state + methods
    });
});
