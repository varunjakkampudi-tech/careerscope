import JobSearchView from '@/components/job-search-view';
import SavedSearchesPanel from '@/components/saved-searches-panel';
import styles from './page.module.css';

export default function JobsPage() {
  return (
    <div className={styles.page}>
      <JobSearchView />
      <SavedSearchesPanel />
    </div>
  );
}
