/** IPC for the Models panel: status, list, settings, select, pull, delete, and starting Ollama. */
import { spawnSync } from 'node:child_process';
import { ipcMain } from 'electron';
import { saveModelSettings, saveSelectedModel, withSavedModelSettings } from '../../app/application.ts';
import { validateOllamaModel, type AppConfig } from '../../config/config.ts';
import { ProviderError } from '../../engines/llm/index.ts';
import { requireConfig, type MainContext } from '../context.ts';
import { publicErrorMessage } from '../errors.ts';
import { ollamaProvider, providerStatus } from '../services/models.ts';

let activeModelPull: AbortController | undefined;

/** Stops a model download in progress (app quit). */
export function cancelModelPull(): void {
  activeModelPull?.abort();
}

export function registerModelIpc(context: MainContext, warmUp: (config: AppConfig) => void): void {
  ipcMain.handle('vyomara:provider-status', () => {
    let config = requireConfig(context);
    return providerStatus(config);
  });

  ipcMain.handle('vyomara:models-list', async () => {
    let config = requireConfig(context);
    const current = config;
    const settings = { numCtx: current.ollamaNumCtx, think: current.ollamaThink };
    const provider = ollamaProvider(current);
    try {
      const installed = await provider.listModels();
      const models = await Promise.all(installed.map(async model => ({ ...model, ...await provider.showModel(model.name) })));
      return { available: true, current: current.ollamaModel, models, settings };
    } catch (error) {
      if (error instanceof ProviderError && error.code === 'unavailable') {
        return { available: false, current: current.ollamaModel, models: [], settings };
      }
      throw new Error(publicErrorMessage(error));
    }
  });

  ipcMain.handle('vyomara:model-settings-set', (_event, input: unknown) => {
    let config = requireConfig(context);
    if (context.busy()) throw new Error('Wait for the current task to finish before changing model settings.');
    const request = typeof input === 'object' && input !== null && !Array.isArray(input)
      ? input as { readonly numCtx?: unknown; readonly think?: unknown }
      : {};
    const numCtx = request.numCtx;
    const think = request.think;
    if (numCtx !== undefined && (typeof numCtx !== 'number' || !Number.isSafeInteger(numCtx) || numCtx < 2_048 || numCtx > 262_144)) {
      throw new Error('Context window must be between 2,048 and 262,144 tokens.');
    }
    if (think !== undefined && typeof think !== 'boolean') throw new Error('Thinking must be on or off.');
    const settings = {
      ...(numCtx === undefined ? {} : { numCtx }),
      ...(think === undefined ? {} : { think }),
    };
    saveModelSettings(config, settings);
    config = withSavedModelSettings(config, settings);
    context.setConfig(config);
    if (numCtx !== undefined) warmUp(config);
    return providerStatus(config);
  });

  ipcMain.handle('vyomara:model-delete', async (_event, input: unknown) => {
    let config = requireConfig(context);
    if (context.busy()) throw new Error('Wait for the current task to finish before removing a model.');
    const request = typeof input === 'object' && input !== null && !Array.isArray(input)
      ? input as { readonly name?: unknown; readonly confirmation?: unknown }
      : {};
    if (typeof request.name !== 'string' || request.confirmation !== 'DELETE') {
      throw new Error('Type DELETE to confirm removing this model.');
    }
    const name = validateOllamaModel(request.name);
    if (name === config.ollamaModel) throw new Error('Switch to another model before removing the one in use.');
    try {
      await ollamaProvider(config).deleteModel(name);
    } catch (error) {
      throw new Error(publicErrorMessage(error));
    }
  });

  ipcMain.handle('vyomara:ollama-start', async () => {
    let config = requireConfig(context);
    if (process.platform !== 'darwin') throw new Error('Starting Ollama from Vyomara is supported on macOS only.');
    const opened = spawnSync('/usr/bin/open', ['-a', 'Ollama'], { stdio: 'ignore' });
    if (opened.status !== 0) {
      throw new Error('Ollama is not installed. Download it from ollama.com, then try again.');
    }
    const provider = ollamaProvider(config);
    for (let attempt = 0; attempt < 30; attempt += 1) {
      try {
        await provider.checkConnection();
        return;
      } catch {
        await new Promise(resolveDelay => setTimeout(resolveDelay, 500));
      }
    }
    throw new Error('Ollama was opened but is not responding yet. Try again in a moment.');
  });

  ipcMain.handle('vyomara:model-select', async (_event, input: unknown) => {
    let config = requireConfig(context);
    if (context.busy()) throw new Error('Wait for the current task to finish before switching models.');
    if (typeof input !== 'string') throw new Error('Choose a model by name.');
    let model: string;
    try {
      model = validateOllamaModel(input);
    } catch (error) {
      throw new Error(error instanceof Error ? error.message : 'The model name is invalid.');
    }
    const candidate: AppConfig = { ...config, provider: 'ollama', ollamaModel: model };
    try {
      if (await ollamaProvider(candidate).checkModelAvailability() !== 'installed') {
        throw new Error(`The model “${model}” is not installed. Pull it first.`);
      }
      saveSelectedModel(config, model);
    } catch (error) {
      throw new Error(error instanceof Error && !(error instanceof ProviderError) ? error.message : publicErrorMessage(error));
    }
    const previous = config;
    config = candidate;
    context.setConfig(config);
    // Free the old model's memory right away (it would otherwise stay loaded for
    // 30 minutes), then load the new one.
    const next = config;
    void (previous.provider === 'ollama' && previous.ollamaModel !== model
      ? ollamaProvider(previous).unload()
      : Promise.resolve()
    ).then(() => warmUp(next));
    return providerStatus(config);
  });

  ipcMain.handle('vyomara:model-pull', async (_event, input: unknown) => {
    let config = requireConfig(context);
    if (activeModelPull) throw new Error('A model download is already in progress.');
    if (typeof input !== 'string') throw new Error('Enter a model name, for example qwen3:14b.');
    let model: string;
    try {
      model = validateOllamaModel(input);
    } catch (error) {
      throw new Error(error instanceof Error ? error.message : 'The model name is invalid.');
    }
    const controller = new AbortController();
    activeModelPull = controller;
    try {
      await ollamaProvider(config).pullModel(model, progress => {
        const mainWindow = context.mainWindow();
        if (mainWindow && !mainWindow.isDestroyed()) {
          mainWindow.webContents.send('vyomara:model-pull-progress', { model, ...progress });
        }
      }, controller.signal);
    } catch (error) {
      if (error instanceof ProviderError && error.code === 'model-not-found') {
        throw new Error(`Ollama could not download “${model}”. Check the name on ollama.com/library.`);
      }
      throw new Error(publicErrorMessage(error));
    } finally {
      activeModelPull = undefined;
    }
  });
}
