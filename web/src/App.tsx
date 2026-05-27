import { useQuery } from '@tanstack/react-query';
import { Route, Routes } from 'react-router-dom';
import { apiFetch } from './api/client';
import FilterBar from './components/FilterBar';
import Footer from './components/Footer';
import ScopeChipRow from './components/ScopeChipRow';
import Sidebar from './components/Sidebar';
import Bottlenecks from './pages/Bottlenecks';
import Flow from './pages/Flow';
import Hotspots from './pages/Hotspots';
import IssueDetail from './pages/IssueDetail';
import NotSynced from './pages/NotSynced';
import Outliers from './pages/Outliers';
import Overview from './pages/Overview';
import Pipelines from './pages/Pipelines';
import PrCycle from './pages/PrCycle';
import PullRequestDetail from './pages/PullRequestDetail';
import Quality from './pages/Quality';
import ReviewHealth from './pages/ReviewHealth';
import Sprints from './pages/Sprints';
import UserMapping from './pages/UserMapping';
import { ThemeProvider } from './theme/ThemeProvider';
import ThemeToggle from './theme/ThemeToggle';

interface Health {
  ok: boolean;
  ready: boolean;
}

export default function App() {
  return (
    <ThemeProvider>
      <AppShell />
    </ThemeProvider>
  );
}

function AppShell() {
  const { data: health, isLoading } = useQuery({
    queryKey: ['health'],
    queryFn: () => apiFetch<Health>('/api/health'),
  });

  if (isLoading) return <div className="full-page">Loading…</div>;
  if (!health?.ready) return <NotSynced />;

  return (
    <div className="app-shell">
      <Sidebar />
      <div className="app-shell__main">
        <header className="app-header">
          <FilterBar />
          <ThemeToggle />
        </header>
        <ScopeChipRow />
        <main className="app-main">
          <Routes>
            <Route path="/" element={<Overview />} />
            <Route path="/pr-cycle" element={<PrCycle />} />
            <Route path="/flow" element={<Flow />} />
            <Route path="/review-health" element={<ReviewHealth />} />
            <Route path="/quality" element={<Quality />} />
            <Route path="/outliers" element={<Outliers />} />
            <Route path="/bottlenecks" element={<Bottlenecks />} />
            <Route path="/hotspots" element={<Hotspots />} />
            <Route path="/pipelines" element={<Pipelines />} />
            <Route path="/sprints" element={<Sprints />} />
            <Route path="/user-mapping" element={<UserMapping />} />
            <Route path="/pulls/:id" element={<PullRequestDetail />} />
            <Route path="/issues/:key" element={<IssueDetail />} />
            <Route path="*" element={<div>Not found</div>} />
          </Routes>
        </main>
        <Footer />
      </div>
    </div>
  );
}
