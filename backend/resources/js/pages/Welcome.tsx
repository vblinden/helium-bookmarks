import { Head } from '@inertiajs/react';
import { useEffect, useState } from 'react';

const REPO = 'https://github.com/vblinden/helium-bookmarks';

const features = [
    {
        title: 'Encrypted on your device',
        body: 'Bookmarks are encrypted in your browser before upload. This server only stores data it can’t read.',
    },
    {
        title: 'No account, no password',
        body: 'A 24-word sync phrase is your login and your encryption key. Nobody else has it, not even us.',
    },
    {
        title: 'Open source, self-hostable',
        body: 'Read every line on GitHub, or run your own sync server with Docker in a few minutes.',
    },
];

export default function Welcome() {
    // The server URL to paste into the extension is wherever this page is served,
    // so self-hosted instances show their own address.
    const [origin, setOrigin] = useState('https://bookmarks.vblinden.dev');
    const [copied, setCopied] = useState(false);

    useEffect(() => {
        setOrigin(window.location.origin);
    }, []);

    async function copy() {
        try {
            await navigator.clipboard.writeText(origin);
            setCopied(true);
            setTimeout(() => setCopied(false), 1500);
        } catch {
            // Clipboard can be blocked; the URL is still selectable.
        }
    }

    return (
        <>
            <Head title="Helium Bookmarks Sync">
                <meta
                    name="description"
                    content="End-to-end encrypted bookmark sync for Helium and other Chromium browsers. No account, no password: just your sync phrase."
                />
            </Head>

            <div className="min-h-screen bg-[#0B1E4A] bg-[radial-gradient(1000px_600px_at_85%_-10%,#24488f_0%,transparent_60%),linear-gradient(160deg,#1B3A7A_0%,#0B1E4A_100%)] text-[#F4F7FC]">
                <div className="mx-auto flex min-h-screen max-w-5xl flex-col px-6 py-8 lg:px-10">
                    <header className="flex items-center justify-between">
                        <div className="flex items-center gap-3 font-semibold">
                            <img src="/icon.svg" alt="" className="h-9 w-9 rounded-[9px] shadow-lg shadow-black/30" />
                            <span>Helium Bookmarks Sync</span>
                        </div>
                        <a
                            href={REPO}
                            className="flex items-center gap-2 rounded-full px-3 py-1.5 text-sm text-[#C9D5EE] transition hover:bg-white/10 hover:text-white"
                        >
                            <GitHubIcon className="h-4 w-4" />
                            GitHub
                        </a>
                    </header>

                    <main className="flex flex-1 flex-col justify-center py-16">
                        <h1 className="max-w-2xl text-4xl leading-[1.08] font-bold tracking-tight sm:text-6xl">
                            Your bookmarks, on every device.
                        </h1>
                        <p className="mt-6 max-w-xl text-lg leading-relaxed text-[#C9D5EE] sm:text-xl">
                            End-to-end encrypted bookmark sync for Helium and other Chromium browsers. No account, no
                            password: just your 24-word sync phrase.
                        </p>

                        <div className="mt-10 flex flex-wrap gap-3">
                            <a
                                href={REPO}
                                className="flex items-center gap-2 rounded-lg bg-white px-5 py-3 font-semibold text-[#13306E] shadow-lg shadow-black/20 transition hover:bg-[#E8EEF9]"
                            >
                                <GitHubIcon className="h-5 w-5" />
                                View on GitHub
                            </a>
                            <a
                                href={`${REPO}/blob/main/SELF_HOSTING.md`}
                                className="rounded-lg px-5 py-3 font-semibold text-white ring-1 ring-white/25 transition ring-inset hover:bg-white/10"
                            >
                                Host your own server
                            </a>
                        </div>

                        <section className="mt-16 grid gap-4 sm:grid-cols-3">
                            {features.map((feature) => (
                                <div
                                    key={feature.title}
                                    className="rounded-xl bg-white/[0.06] p-5 ring-1 ring-white/10 ring-inset"
                                >
                                    <h2 className="font-semibold">{feature.title}</h2>
                                    <p className="mt-2 text-sm leading-relaxed text-[#C9D5EE]">{feature.body}</p>
                                </div>
                            ))}
                        </section>

                        <section className="mt-6 flex flex-col gap-4 rounded-xl bg-black/20 p-5 ring-1 ring-white/10 ring-inset sm:flex-row sm:items-center sm:justify-between">
                            <div>
                                <p className="flex items-center gap-2 font-semibold">
                                    <span className="h-2 w-2 rounded-full bg-[#7EE2B8]" />
                                    This is a sync server
                                </p>
                                <p className="mt-1 text-sm text-[#C9D5EE]">
                                    Enter this address in the extension’s Settings to sync through it.
                                </p>
                            </div>
                            <div className="flex items-center gap-2">
                                <code className="rounded-md bg-black/30 px-3 py-2 font-mono text-sm select-all">
                                    {origin}
                                </code>
                                <button
                                    type="button"
                                    onClick={copy}
                                    className="w-[4.5rem] rounded-md bg-white/10 px-3 py-2 text-sm font-medium transition hover:bg-white/20"
                                >
                                    {copied ? 'Copied' : 'Copy'}
                                </button>
                            </div>
                        </section>
                    </main>

                    <footer className="flex flex-wrap items-center justify-between gap-3 border-t border-white/10 pt-6 text-sm text-[#93A6CC]">
                        <span>Only encrypted data is stored here.</span>
                        <nav className="flex gap-5">
                            <a href={`${REPO}/blob/main/PRIVACY.md`} className="hover:text-white">
                                Privacy
                            </a>
                            <a href={`${REPO}/blob/main/SELF_HOSTING.md`} className="hover:text-white">
                                Self-hosting
                            </a>
                            <a href={`${REPO}/issues`} className="hover:text-white">
                                Support
                            </a>
                        </nav>
                    </footer>
                </div>
            </div>
        </>
    );
}

function GitHubIcon({ className }: { className?: string }) {
    return (
        <svg viewBox="0 0 16 16" fill="currentColor" aria-hidden="true" className={className}>
            <path d="M8 0C3.58 0 0 3.58 0 8c0 3.54 2.29 6.53 5.47 7.59.4.07.55-.17.55-.38 0-.19-.01-.82-.01-1.49-2.01.37-2.53-.49-2.69-.94-.09-.23-.48-.94-.82-1.13-.28-.15-.68-.52-.01-.53.63-.01 1.08.58 1.23.82.72 1.21 1.87.87 2.33.66.07-.52.28-.87.51-1.07-1.78-.2-3.64-.89-3.64-3.95 0-.87.31-1.59.82-2.15-.08-.2-.36-1.02.08-2.12 0 0 .67-.21 2.2.82.64-.18 1.32-.27 2-.27.68 0 1.36.09 2 .27 1.53-1.04 2.2-.82 2.2-.82.44 1.1.16 1.92.08 2.12.51.56.82 1.27.82 2.15 0 3.07-1.87 3.75-3.65 3.95.29.25.54.73.54 1.48 0 1.07-.01 1.93-.01 2.2 0 .21.15.46.55.38A8.013 8.013 0 0 0 16 8c0-4.42-3.58-8-8-8Z" />
        </svg>
    );
}
