import type { ExportView } from '../export.ts';
import css from './panel.css';

export function createDownloadPanel(onDownload: () => void) {
    const stylesheet = new CSSStyleSheet();
    stylesheet.replaceSync(css);

    const host = document.createElement('div');
    const root = host.attachShadow({ mode: 'closed' });
    root.adoptedStyleSheets = [stylesheet];
    root.innerHTML = `
        <main popover="auto" role="dialog" aria-label="BookExport" data-stage="idle">
            <header>
                <span class="product">BookExport</span>
                <button class="close" type="button" aria-label="Close popup" autofocus></button>
            </header>
            <div class="download">
                <div class="preview" aria-hidden="true">
                    <div class="ebook">EPUB</div>
                </div>
                <h1 id="book-title">Download a book</h1>
                <p id="status" role="status" hidden></p>
                <progress aria-label="EPUB download progress" hidden></progress>
                <button class="download-button" type="button" disabled>Download EPUB</button>
                <p class="resource-warning" hidden></p>
            </div>
        </main>
    `;

    const dialog = root.querySelector('main');
    const heading = root.querySelector('#book-title');
    const progress = root.querySelector('progress');
    const status = root.querySelector('#status');
    const button = root.querySelector<HTMLButtonElement>('.download-button');
    const warning = root.querySelector<HTMLElement>('.resource-warning');
    const closeButton = root.querySelector<HTMLButtonElement>('.close');
    if (
        !dialog ||
        !heading ||
        !progress ||
        !status ||
        !button ||
        !warning ||
        !closeButton
    )
        throw new Error('Download panel is incomplete');

    document.documentElement.append(host);

    const close = () => dialog.hidePopover();
    const toggle = () => dialog.togglePopover();

    const render = ({
        available,
        bookTitle,
        stage = 'idle',
        running = false,
        disabled = false,
        done = 0,
        total = 0,
        message = '',
        warning: warningText = '',
    }: { available: boolean; bookTitle: string } & Partial<ExportView>) => {
        const completed = stage === 'completed';
        const failed = stage === 'failed';
        const indeterminate = stage === 'preparing' || stage === 'images' || stage === 'packaging';
        const title = available && bookTitle ? bookTitle : 'Download a book';
        if (heading.textContent !== title) heading.textContent = title;
        if (dialog.dataset.stage !== stage) dialog.dataset.stage = stage;

        const announcement =
            stage === 'chapters' && total
                ? done + ' of ' + total + ' chapters'
                : message || (available ? '' : 'Open a book in the WeRead reader.');
        if (status.textContent !== announcement) status.textContent = announcement;
        status.toggleAttribute('hidden', !announcement);
        const label =
            stage === 'cancelling'
                ? 'Cancelling…'
                : running
                  ? 'Cancel download'
                  : failed
                    ? 'Retry download'
                    : completed
                      ? 'Download again'
                      : 'Download EPUB';
        if (button.textContent !== label) button.textContent = label;
        button.disabled = !available || disabled;
        button.toggleAttribute('data-running', running);
        if (failed) button.setAttribute('aria-describedby', 'status');
        else button.removeAttribute('aria-describedby');
        if (warning.textContent !== warningText) warning.textContent = warningText;
        warning.hidden = !warningText;

        progress.hidden = !running && !failed && !completed;
        const max = total || 1;
        const value = completed ? max : done;
        if (indeterminate) {
            progress.removeAttribute('value');
            progress.removeAttribute('aria-valuetext');
        } else {
            if (progress.max !== max) progress.max = max;
            if (!progress.hasAttribute('value') || progress.value !== value) progress.value = value;
            const text = failed
                ? 'Export failed'
                : completed
                  ? 'Export complete'
                  : total
                    ? done + ' of ' + total + ' chapters'
                    : '';
            if (text) progress.setAttribute('aria-valuetext', text);
            else progress.removeAttribute('aria-valuetext');
        }
    };

    closeButton.addEventListener('click', close);
    button.addEventListener('click', onDownload);
    return { close, render, toggle };
}
