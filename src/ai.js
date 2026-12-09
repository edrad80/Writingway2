// AI initialization helper
// Exposes window.AI.init(app), which performs the model health check and updates
// the app state, and window.AI.refreshKeyStatus(app), which answers the same
// question again when the writer changes the provider in AI Settings.
(function () {
    // Providers that don't require a browser-side API key. On hosted deployments
    // the keys live on the server; the list is shared with
    // src/modules/ai-settings.js (see api/ai.js).
    const hostedProviders = () => (window.AISettings && window.AISettings.HOSTED_PROVIDERS) ||
        ['anthropic', 'deepseek', 'kimi'];

    // What the chosen provider, the mode and the keys the server was given add up
    // to. A keyless provider is ready only when the server that holds the key has
    // one: the runtime reports the keys it was given (api/runtime-info.js), so a
    // deployment with none says so instead of reporting "AI Ready" and failing on
    // the first request.
    function providerStatus(app, provider) {
        const hostedKeyless = !!(app.runtimeInfo && app.runtimeInfo.hosted) &&
            hostedProviders().includes(provider);
        const serverKeyMissing = hostedKeyless &&
            !!(window.AISettings && window.AISettings.serverKeyMissing) &&
            window.AISettings.serverKeyMissing(app, provider);
        const hasApiKey = !!(app.aiApiKey && app.aiApiKey.length > 0);
        const noKeyRequired = provider === 'lmstudio' || (hostedKeyless && !serverKeyMissing);
        return { ready: hasApiKey || noKeyRequired, keyMissing: serverKeyMissing, noKeyRequired };
    }

    // The model the writer would write with, named as its provider lists it.
    function chosenModelName(app, provider) {
        const listed = (app.providerModels && app.providerModels[provider]) || [];
        const found = listed.find(model => model.id === app.aiModel);
        return found ? found.name : app.aiModel;
    }

    async function init(app) {
        try {
            // Check what mode the user has configured
            const aiMode = app.aiMode || 'api'; // Default to API mode
            const provider = app.aiProvider || 'anthropic';
            const status = providerStatus(app, provider);
            app.aiKeyMissing = status.keyMissing;

            // If using API mode and has API key (or provider doesn't need one), mark as ready
            if (aiMode === 'api' && status.ready) {
                if (app.updateLoadingScreen) {
                    app.updateLoadingScreen(60, 'AI Ready', `Connected to ${provider}`);
                }
                app.aiStatus = 'ready';

                const modelDisplayName = chosenModelName(app, provider);
                app.aiStatusText = modelDisplayName ? `AI Ready (${modelDisplayName})` : `AI Ready (${provider})`;
                console.log(`✓ AI configured with ${provider}${status.noKeyRequired ? ' (no API key required)' : ''}`);
                return;
            }

            // A keyless provider whose server holds no key: name the provider and
            // say where the key goes, so the buttons that need it are not just
            // quietly dead.
            if (aiMode === 'api' && status.keyMissing) {
                const providerLabel = (window.AISettings && window.AISettings.providerName
                    && window.AISettings.providerName(provider)) || provider;
                if (app.updateLoadingScreen) {
                    app.updateLoadingScreen(60, 'AI needs an API key',
                        `No ${providerLabel} key is set for this deployment`);
                }
                app.aiStatus = 'not-configured';
                app.aiStatusText = 'Add an API key';
                app.showModelLoading = false;
                console.log(`ℹ️ No ${providerLabel} key is set on this deployment. ` +
                    'Add one in AI Settings to write here.');
                return;
            }

            // If using local mode, try to connect to llama-server
            if (aiMode === 'local') {
                if (!app.runtimeInfo || !app.runtimeInfo.localAIAvailable) {
                    if (app.updateLoadingScreen) {
                        app.updateLoadingScreen(60, 'Local AI unavailable', 'Add a GGUF model and install llama.cpp to enable it');
                    }
                    app.aiStatus = 'not-configured';
                    app.aiStatusText = 'Configure AI';
                    app.showModelLoading = false;
                    console.log('ℹ️ Local GGUF mode is unavailable on this system right now.');
                    return;
                }

                if (app.updateLoadingScreen) {
                    app.updateLoadingScreen(55, 'Connecting to AI...', 'Checking local server...');
                }
                app.showModelLoading = true;
                app.loadingMessage = 'Connecting to local AI server...';
                app.loadingProgress = 30;

                const endpoint = app.aiEndpoint || 'http://localhost:8080';
                const response = await fetch(endpoint + '/health', {
                    method: 'GET',
                    signal: AbortSignal.timeout(3000) // 3 second timeout
                });

                if (response.ok) {
                    if (app.updateLoadingScreen) {
                        app.updateLoadingScreen(65, 'AI Connected!', 'Local server is ready');
                    }
                    app.loadingProgress = 100;
                    app.loadingMessage = 'Connected to AI!';

                    await new Promise(resolve => setTimeout(resolve, 500));

                    app.aiStatus = 'ready';
                    app.aiStatusText = 'AI Ready (Local Server)';
                    app.showModelLoading = false;

                    console.log('✓ Connected to llama-server successfully');
                    return;
                }
            }

            // If we get here, no AI is configured
            if (app.updateLoadingScreen) {
                app.updateLoadingScreen(60, 'AI not configured', 'You can set this up later');
            }
            app.aiStatus = 'not-configured';
            app.aiStatusText = 'Configure AI';
            app.showModelLoading = false;

            // Detailed logging for debugging configuration issues
            const configDetails = [];
            if (aiMode === 'api') {
                if (!status.ready) {
                    configDetails.push(`Missing API key for ${provider}`);
                }
            }
            console.log('ℹ️ AI not configured. Click "Configure AI" to set up.');
            if (configDetails.length > 0) {
                console.log('   Reason:', configDetails.join(', '));
            }

        } catch (error) {
            // Connection failed or timeout - gracefully handle
            console.log('AI connection attempt failed (this is OK for first-time users):', error.message);

            if (app.aiMode === 'local') {
                if (app.updateLoadingScreen) {
                    app.updateLoadingScreen(60, 'Local AI offline', 'You can configure this later');
                }
                app.aiStatus = 'error';
                app.aiStatusText = 'Local server offline';
                console.log('💡 To use local AI: Run start.bat or configure an API provider');
            } else {
                if (app.updateLoadingScreen) {
                    app.updateLoadingScreen(60, 'AI not configured', 'Configure in settings');
                }
                app.aiStatus = 'not-configured';
                app.aiStatusText = 'Configure AI';
                console.log('💡 Click "Configure AI" to set up an API provider');
            }

            app.showModelLoading = false;
        }
    }

    // The status line answers for the provider the writer is on now. AI Settings
    // asks for this when the provider changes, so a switch does not leave the
    // outgoing provider's complaint on screen until a reload. Local mode is left
    // to the loading-time check, which probes the local server.
    function refreshKeyStatus(app) {
        if ((app.aiMode || 'api') !== 'api') return;
        const provider = app.aiProvider || 'anthropic';
        const status = providerStatus(app, provider);
        app.aiKeyMissing = status.keyMissing;
        if (status.ready) {
            const modelDisplayName = chosenModelName(app, provider);
            app.aiStatus = 'ready';
            app.aiStatusText = modelDisplayName ? `AI Ready (${modelDisplayName})` : `AI Ready (${provider})`;
            return;
        }
        app.aiStatus = 'not-configured';
        app.aiStatusText = status.keyMissing ? 'Add an API key' : 'Configure AI';
    }

    window.AI = window.AI || {};
    window.AI.init = init;
    window.AI.refreshKeyStatus = refreshKeyStatus;
})();
