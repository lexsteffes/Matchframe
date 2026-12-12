import { Icon } from '../components/Icon'

const info: Record<string, { title: string; icon: string; milestone: string; text: string }> = {
  boards: {
    title: 'Tagging-Boards',
    icon: 'boards',
    milestone: 'Meilenstein 2',
    text: 'Eigene Boards mit Kategorien, Farben, Tastenkürzeln sowie Vor- und Nachlaufzeiten.',
  },
  szenen: {
    title: 'Szenen-Bibliothek',
    icon: 'scenes',
    milestone: 'Meilenstein 3',
    text: 'Alle getaggten Szenen nach Tag und Spieler filtern, auswählen und sortieren.',
  },
  editor: {
    title: 'Clip-Editor',
    icon: 'editor',
    milestone: 'Meilenstein 4',
    text: 'Szenen kürzen oder verlängern und mit Pfeilen, Flächen, Text und Kommentaren versehen.',
  },
  export: {
    title: 'Export',
    icon: 'export',
    milestone: 'Meilenstein 5',
    text: 'Einzelne Clips oder ganze Zusammenschnitte (z. B. „Alle Szenen Spielaufbau“) als Video.',
  },
}

export function Placeholder({ what }: { what: string }) {
  const i = info[what] ?? info.boards
  return (
    <div className="page">
      <div className="empty-state">
        <div className="empty-icon">
          <Icon name={i.icon} size={28} />
        </div>
        <h1>{i.title}</h1>
        <p className="muted">{i.text}</p>
        <span className="pill">Kommt in {i.milestone}</span>
      </div>
    </div>
  )
}
