import { useState } from 'react';
import { ChevronDown, ChevronRight, Folder, FolderOpen } from 'lucide-react';
import type { Client } from '../services/api';

interface ClientSidebarTreeProps {
  clients: Client[];
  activeClientId?: string;
  onSelectClient: (clientId: string) => void;
}

export function ClientSidebarTree({
  clients,
  activeClientId,
  onSelectClient,
}: ClientSidebarTreeProps) {
  const [expanded, setExpanded] = useState(true);

  return (
    <div className="sidebar-tree">
      <button
        className="tree-toggle"
        onClick={() => setExpanded((e) => !e)}
        aria-expanded={expanded}
      >
        {expanded ? <ChevronDown size={13} /> : <ChevronRight size={13} />}
        <span>CLIENT FOLDERS</span>
      </button>

      {expanded && (
        <div className="tree-list">
          {clients.map((c) => {
            const isActive = c.id === activeClientId;
            return (
              <button
                key={c.id}
                className={isActive ? 'tree-item active' : 'tree-item'}
                onClick={() => onSelectClient(c.id)}
              >
                {isActive ? <FolderOpen size={14} /> : <Folder size={14} />}
                <span className="tree-name">{c.name}</span>
                {c.score !== undefined && (
                  <span className="tree-score">{c.score}</span>
                )}
              </button>
            );
          })}
        </div>
      )}
    </div>
  );
}
