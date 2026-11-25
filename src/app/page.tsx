export default function HomePage() {
  return (
    <main className="mx-auto flex min-h-svh max-w-5xl flex-col justify-center px-6 py-16 sm:px-12">
      <div className="mb-10 flex items-center gap-3 text-sm font-medium text-emerald-300">
        <span aria-hidden="true" className="flex size-9 items-center justify-center rounded-xl bg-emerald-300 text-lg text-slate-950">#</span>
        Chat Room
      </div>
      <p className="mb-4 text-sm tracking-widest text-slate-400">讓對話開始的地方</p>
      <h1 className="max-w-2xl text-4xl font-semibold leading-tight tracking-tight sm:text-6xl">每一段連結，<br />從一句話開始。</h1>
      <p className="mt-6 max-w-xl text-base leading-8 text-slate-400">歡迎來到 Chat Room。聊天室功能準備中，期待在這裡與你相遇。</p>
      <div className="mt-12 rounded-2xl border border-slate-800 bg-slate-900/60 p-6 sm:p-8">
        <div className="flex items-center gap-3">
          <span aria-hidden="true" className="size-2 rounded-full bg-amber-300" />
          <h2 className="font-medium">聊天室即將開放</h2>
        </div>
        <p className="mt-3 text-sm leading-7 text-slate-400">目前尚未開放建立房間、加入房間與傳送訊息，請稍後再回來看看。</p>
      </div>
      <footer className="mt-12 text-xs text-slate-500">Chat Room · 在這裡，保持連結。</footer>
    </main>
  );
}
