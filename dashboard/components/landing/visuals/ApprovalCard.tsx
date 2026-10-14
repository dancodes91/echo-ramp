import styles from './ApprovalCard.module.css';

const people = [
  { id: 'owner', initials: 'OW', name: 'Owner', role: 'Must approve' },
  { id: 'admin', initials: 'AD', name: 'Admin', role: 'Must approve' },
];

export function ApprovalCard() {
  return (
    <article className={styles.card} data-approval>
      <p className={styles.kicker}>Payment</p>
      <h3 className={styles.title}>Supplier, Brazil</h3>
      <p className={styles.amount}>25,000.00 USD</p>
      <div className={styles.people}>
        {people.map((person) => (
          <div key={person.id} className={styles.person} data-approver>
            <span className={styles.avatar} data-avatar>
              {person.initials}
            </span>
            <div>
              <p className={styles.name}>{person.name}</p>
              <p className={styles.role}>{person.role}</p>
            </div>
          </div>
        ))}
      </div>
      <p className={styles.badge} data-badge>
        2 of 2 approved
      </p>
    </article>
  );
}
