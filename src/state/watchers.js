/**
 * Watchers Module
 * Sets up Alpine.js watchers for reactive state changes
 */

function setupWatchers(app) {
    // Watch for preview mode changes and stop TTS when switching to edit mode
    app.$watch('showMarkdownPreview', (isPreview) => {
        if (!isPreview && app.isReading) {
            // Switched from preview to edit mode while reading - stop TTS
            if (window.TTS && typeof window.TTS.stop === 'function') {
                window.TTS.stop();
            }
            app.isReading = false;
        }
    });

    // Watch AI settings and auto-save when they change (but not during initialization)
    app.$watch('aiMode', () => {
        if (!app.isInitializing && window.AISettings && typeof window.AISettings.saveGenerationParams === 'function') {
            window.AISettings.saveGenerationParams(app);
        }
    });

    app.$watch('aiProvider', () => {
        if (!app.isInitializing && window.AISettings && typeof window.AISettings.saveGenerationParams === 'function') {
            window.AISettings.saveGenerationParams(app);
        }
    });

    app.$watch('aiModel', () => {
        if (!app.isInitializing && window.AISettings && typeof window.AISettings.saveGenerationParams === 'function') {
            window.AISettings.saveGenerationParams(app);
        }
    });

    app.$watch('aiApiKey', () => {
        if (!app.isInitializing && window.AISettings && typeof window.AISettings.saveGenerationParams === 'function') {
            window.AISettings.saveGenerationParams(app);
        }
    });

    app.$watch('aiEndpoint', () => {
        if (!app.isInitializing && window.AISettings && typeof window.AISettings.saveGenerationParams === 'function') {
            window.AISettings.saveGenerationParams(app);
        }
    });

    // One slider sets every step, since a writer moving it means "all of it"; the
    // sliders in the feature list can then give a single step a value of its own.
    // See AI_TASKS in src/modules/ai-settings.js.
    app.$watch('temperature', () => {
        if (app.isInitializing) return;
        if (typeof app.setAllTaskTemperatures === 'function') app.setAllTaskTemperatures(app.temperature);
        if (window.AISettings && typeof window.AISettings.saveGenerationParams === 'function') {
            window.AISettings.saveGenerationParams(app);
        }
    });

    app.$watch('maxTokens', () => {
        if (!app.isInitializing && window.AISettings && typeof window.AISettings.saveGenerationParams === 'function') {
            window.AISettings.saveGenerationParams(app);
        }
    });

    app.$watch('forceNonStreaming', () => {
        if (!app.isInitializing && window.AISettings && typeof window.AISettings.saveGenerationParams === 'function') {
            window.AISettings.saveGenerationParams(app);
        }
    });

    // The find bar searches the open scene, so its count belongs to that scene.
    // The watcher fires on edits too, and an edit is not a change of scene.
    let findSceneId = null;
    app.$watch('currentScene', scene => {
        const id = scene ? scene.id : null;
        if (id === findSceneId) return;
        findSceneId = id;
        if (!app.showFindReplace || !window.FindReplace) return;
        window.FindReplace.count(app);
    });
}

// Expose globally for Alpine.js
window.setupWatchers = setupWatchers;
