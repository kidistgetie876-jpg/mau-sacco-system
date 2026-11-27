import { Menu } from 'lucide-react';

export default function Topbar({ user, onToggleSidebar }) {
  return (
    <header className="bg-white border-b border-slate-200 px-4 sm:px-6 py-4 flex justify-between items-center gap-3">
      <div className="flex items-center gap-3">
        <button
          onClick={onToggleSidebar}
          className="lg:hidden p-2 rounded-lg text-slate-600 hover:bg-slate-100 cursor-pointer"
          aria-label="Toggle Menu"
        >
          <Menu size={20} />
        </button>
        <h1 className="font-bold text-slate-800 text-sm sm:text-base">
          Mekdela Amba University — Staff Saving & Credit System
        </h1>
      </div>
      <span className="text-xs sm:text-sm text-slate-600 whitespace-nowrap">
        {user.full_name} <span className="text-slate-400">({user.username})</span>
      </span>
    </header>
  );
}