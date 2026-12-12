import { Head } from '@inertiajs/react';

import { GoArtwork } from '../welcome/artwork';

interface Props {
    laravelVersion: string;
}

export default function Welcome({ laravelVersion }: Props) {
    return (
        <>
            <Head title="Helium Bookmarks" />

            <div className="flex min-h-screen flex-col items-center bg-[#FDFDFC] p-6 text-[#1b1b18] lg:justify-center lg:p-8 dark:bg-[#0a0a0a]">
                <div className="flex w-full items-center justify-center opacity-100 transition-opacity duration-750 lg:grow starting:opacity-0">
                    <main className="group flex w-full max-w-[335px] flex-col-reverse rounded-lg shadow-[0px_1px_2px_rgba(0,0,0,0.04),0px_12px_32px_-12px_rgba(0,0,0,0.1)] lg:max-w-4xl lg:flex-row dark:shadow-none">
                        <div className="relative z-10 flex-1 rounded-br-lg rounded-bl-lg bg-white p-6 pb-6 text-[13px] leading-[20px] shadow-[inset_0px_0px_0px_1px_rgba(26,26,0,0.16)] lg:rounded-tl-lg lg:rounded-br-none lg:px-20 lg:pt-14 lg:pb-10 dark:bg-[#161615] dark:text-[#EDEDEC] dark:shadow-[inset_0px_0px_0px_1px_#fffaed2d]">
                            <p className="mb-6 text-sm font-semibold tracking-tight text-zinc-900 dark:text-[#EDEDEC]">
                                Helium Bookmarks
                            </p>

                            <h1 className="mb-1 font-medium">Phrase-based sync</h1>
                            <p className="mb-2 text-[#706f6c] dark:text-[#A1A09A]">
                                No email or password. Your 24-word sync phrase is the only key to your encrypted
                                bookmarks.
                            </p>

                            <ul className="mb-4 flex flex-col lg:mb-6">
                                <li className="relative flex items-center gap-4 py-2 before:absolute before:top-1/2 before:bottom-0 before:left-[0.4rem] before:border-l before:border-[#e3e3e0] dark:before:border-[#3E3E3A]">
                                    <TimelineDot />
                                    <span>Load the extension in Helium and create a sync phrase</span>
                                </li>
                                <li className="relative flex items-center gap-4 py-2 before:absolute before:top-0 before:bottom-1/2 before:left-[0.4rem] before:border-l before:border-[#e3e3e0] dark:before:border-[#3E3E3A]">
                                    <TimelineDot />
                                    <span>
                                        Write the phrase down and store it safely — if it is lost, synced data cannot be
                                        recovered
                                    </span>
                                </li>
                            </ul>

                            <p className="mt-6 text-[#706f6c] lg:mt-8 dark:text-[#A1A09A]">
                                Sync API ready · Laravel Go v{laravelVersion}
                            </p>
                        </div>

                        <div className="relative -mb-px aspect-[335/364] w-full shrink-0 overflow-hidden rounded-t-lg lg:mb-0 lg:-ml-px lg:aspect-auto lg:w-[438px] lg:rounded-t-none lg:rounded-r-lg">
                            <GoArtwork />
                            <div className="pointer-events-none absolute inset-x-0 bottom-0 z-20 h-14 bg-gradient-to-t from-[#2a2e16]/35 via-[#2a2e16]/10 to-transparent lg:inset-x-auto lg:inset-y-0 lg:left-0 lg:h-auto lg:w-16 lg:bg-gradient-to-r" />
                            <div className="pointer-events-none absolute inset-0 z-20 rounded-t-lg shadow-[inset_0px_0px_0px_1px_rgba(26,26,0,0.16),inset_0px_0px_28px_rgba(32,36,16,0.22)] lg:rounded-t-none lg:rounded-r-lg dark:shadow-[inset_0px_0px_0px_1px_#fffaed2d,inset_0px_0px_28px_rgba(0,0,0,0.28)]" />
                        </div>
                    </main>
                </div>
            </div>
        </>
    );
}

function TimelineDot() {
    return (
        <div className="relative z-10 flex h-2 w-2 items-center justify-center rounded-full bg-[#e3e3e0] ring-4 ring-white dark:bg-[#3E3E3A] dark:ring-[#161615]">
            <div className="h-1 w-1 rounded-full bg-[#1b1b18] dark:bg-[#EDEDEC]" />
        </div>
    );
}
