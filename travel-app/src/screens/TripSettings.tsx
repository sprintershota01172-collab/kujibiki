import { Segmented } from '../ui/form';
import { navigate } from '../ui/router';
import Notifications from './Notifications';
import Share from './Share';
import { TripHeader, useTripCtx } from './TripShell';

export type TripSettingsSection = 'share' | 'notify';

/** 旅行の設定（ヘッダーの歯車から）: パートナー共有と通知をここでまとめて管理する */
export default function TripSettings({ section }: { section: TripSettingsSection }) {
  const { trip } = useTripCtx();
  return (
    <div className="screen trip-settings">
      <TripHeader title="旅行の設定" />
      <div className="trip-settings-seg">
        <Segmented
          value={section}
          onChange={(v) => navigate(`/t/${trip.id}/${v}`, { replace: true })}
          options={[
            { value: 'share', label: 'パートナー共有' },
            { value: 'notify', label: '通知' },
          ]}
          label="設定の種類"
        />
      </div>
      {section === 'share' ? <Share embedded /> : <Notifications embedded />}
    </div>
  );
}
