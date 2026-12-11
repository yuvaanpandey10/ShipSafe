import { SHARED_PACKAGE_NAME } from "@shipsafe/shared";

export default function App() {
  return (
    <main className="flex min-h-screen flex-col items-center justify-center gap-2 bg-slate-950 text-slate-100">
      <h1 className="text-4xl font-bold">ShipSafe</h1>
      <p className="text-slate-400">Ship releases safely. Nothing publishes without you.</p>
      <p className="text-xs text-slate-600">shared package: {SHARED_PACKAGE_NAME}</p>
    </main>
  );
}
