import CareerLinksView from '@/components/career-links-view';
import styles from './page.module.css';

export default function CareerResourcesPage() {
  return (
    <div className={styles.page}>
      <CareerLinksView />
    </div>
  );
}
