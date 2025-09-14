# 🏓 Kicker ELO - Modern

A modern rewrite of the Kicker ELO Rating System using Astro, TypeScript, and Tailwind CSS.

## 🚀 Features

- **Static Site Generation** with Astro for blazing fast performance
- **TypeScript** for type-safe development
- **Tailwind CSS** for modern, responsive design
- **SQLite Integration** for data persistence
- **Node.js Scraper** to collect match data from TFVB/DTFB
- **ELO Rating System** for player rankings

## 📁 Project Structure

```
├── src/
│   ├── components/          # Reusable Astro components
│   ├── layouts/            # Page layouts
│   ├── pages/              # Astro pages (routes)
│   ├── database/           # Database utilities
│   ├── scraper/            # TypeScript scraper
│   ├── types/              # TypeScript type definitions
│   └── utils/              # Utility functions
├── legacy/                 # Original C++/Qt code (preserved)
├── public/                 # Static assets
└── dist/                   # Built site output
```

## 🛠️ Development

### Prerequisites

- Node.js 18+ 
- npm or yarn
- SQLite database (existing `db-tfvb.sqlite`)

### Setup

```bash
# Install dependencies
npm install

# Start development server
npm run dev

# Build for production
npm run build

# Preview production build
npm run preview
```

### Scraper Usage

The scraper has been ported from C++/Qt to Node.js/TypeScript:

```bash
# Run scraper with league sources
npm run scraper:dev -- ./db-tfvb.sqlite -l tfvb-league.sources

# Run scraper with tournaments
npm run scraper:dev -- ./db-tfvb.sqlite -t 15 -s tfvb

# Build scraper for production
npm run scraper:build
```

### Available Scripts

- `npm run dev` - Start Astro dev server
- `npm run build` - Build static site
- `npm run preview` - Preview built site
- `npm run scraper:dev` - Run TypeScript scraper
- `npm run scraper:build` - Build scraper to JavaScript

## 📊 Database Schema

The project uses the existing SQLite schema:

- **players** - Player information (ID from TFVB)
- **competitions** - League games and tournaments
- **matches** - Individual matches (single/double)
- **played_matches** - Player-match relationships
- **elo_current** - Current ELO ratings
- **elo_separate** - Historical ELO changes (separate single/double)
- **elo_combined** - Historical ELO changes (combined rating)
- **player_vs_player_stats** - Head-to-head statistics

## 🎯 Migration from Legacy

The legacy C++/Qt code has been preserved in the `legacy/` directory. Key improvements in the modern version:

### Frontend
- **C++/Qt** → **Astro + TypeScript**
- **Custom CSS** → **Tailwind CSS**
- **Desktop App** → **Static Website**

### Scraper
- **C++/Qt + Gumbo Parser** → **Node.js + Cheerio**
- **QNetworkAccessManager** → **node-fetch**
- **Custom HTTP handling** → **Modern async/await**

### Benefits
- 📱 **Mobile-friendly** responsive design
- ⚡ **Faster** static site generation
- 🔧 **Easier deployment** (any static host)
- 👨‍💻 **Better DX** with TypeScript and modern tooling
- 🌐 **Web-native** instead of desktop-only

## 🚀 Deployment

### Static Hosting (Recommended)
- Vercel
- Netlify  
- GitHub Pages
- Firebase Hosting

### Build Command
```bash
npm run build
```

### Output
Static files in `dist/` directory

## 🔄 Future Enhancements

- [ ] Real-time data updates
- [ ] Player profile pages
- [ ] Match history visualization
- [ ] Tournament brackets
- [ ] Firebase/PostgreSQL migration
- [ ] API endpoints for dynamic data
- [ ] User authentication
- [ ] Match result submission

## 📝 License

This project maintains the same license as the original kicker-elo project.

## 🤝 Contributing

1. Fork the repository
2. Create a feature branch
3. Make your changes
4. Submit a pull request

---

**Original Project**: [wheeland/kicker-elo](https://github.com/wheeland/kicker-elo)  
**Modern Fork**: [robinboehm/kicker-elo](https://github.com/robinboehm/kicker-elo)