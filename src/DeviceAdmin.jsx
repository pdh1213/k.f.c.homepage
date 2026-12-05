import React, { useEffect, useRef, useState } from 'react';
import { api, fmtDate } from './api.js';
import './device-admin.css';

const PATH = '/api/admin/mdm';
const POLICIES = [
  ['kioskEnabled', 'kiosk_enabled', 'kioskApplied', '전용 앱 모드', '홈·최근 앱 이동을 막고 K.F.C. 앱에 고정합니다.'],
  ['wifiLocked', 'wifi_locked', 'wifiApplied', 'Wi-Fi 설정 잠금', 'Wi-Fi를 켜고 기기에서 연결 설정을 변경하지 못하게 합니다.'],
  ['bluetoothBlocked', 'bluetooth_blocked', 'bluetoothApplied', '블루투스 차단', '블루투스 연결과 신규 페어링을 제한합니다.'],
  ['filesRestricted', 'files_restricted', 'filesApplied', '파일 반출 제한', 'USB 파일 전송, 외장 저장소, 블루투스 공유, 화면 캡처를 제한합니다.'],
  ['disableCamera', 'disable_camera', 'camera_applied', '카메라 제한', '동아리 기기의 카메라 앱 사용을 제한합니다.'],
];
const CONTROL_GROUPS = [
  ['파일 전송과 화면', [
    ['usbFilesBlocked', 'usb_files_blocked', 'USB 파일 전송'], ['externalMediaBlocked', 'external_media_blocked', '외장 저장소'],
    ['bluetoothSharingBlocked', 'bluetooth_sharing_blocked', '블루투스 파일 공유'], ['screenCaptureBlocked', 'screen_capture_blocked', '화면 캡처'],
  ]],
  ['앱과 시스템', [
    ['unknownAppsBlocked', 'unknown_apps_blocked', '알 수 없는 출처의 앱 설치'], ['uninstallBlocked', 'uninstall_blocked', '설치된 앱 삭제'],
    ['newUsersBlocked', 'new_users_blocked', 'Android 계정 사용자 추가'], ['factoryResetBlocked', 'factory_reset_blocked', '설정에서 공장 초기화'],
    ['volumeLocked', 'volume_locked', '볼륨 변경'],
  ]],
  ['네트워크', [
    ['hotspotBlocked', 'hotspot_blocked', '핫스팟 및 테더링 설정'], ['vpnLocked', 'vpn_locked', 'VPN 설정 변경'],
  ]],
];
const UPDATE_STATE = { current: '최신 버전', installing: '설치 중', retry: '다음 확인에서 재시도', approval: 'Android 설치 승인 필요' };
const CHARGE = { charging: '충전 중', full: '충전 완료', plugged: '전원 연결', battery: '배터리 사용 중' };
const HEALTH = { good: '정상', overheat: '과열', dead: '배터리 이상', overvoltage: '과전압', failure: '상태 확인 필요', cold: '저온' };

function connectivity(device, now) {
  if (!device.paired_at) return '대기';
  return device.last_seen && now - Date.parse(device.last_seen) < (device.agent_version >= 3 ? 2 : 25) * 60_000 ? '온라인' : '오프라인';
}

function Badge({ state, children }) {
  return <span className="mdm-badge" data-state={state}>{children}</span>;
}

function Battery({ telemetry }) {
  return Number.isInteger(telemetry?.battery)
    ? <span className="mdm-battery" aria-label={`배터리 ${telemetry.battery}%`} data-low={telemetry.battery <= 20}>
      <span className="mdm-battery-track" aria-hidden="true"><span style={{ inlineSize: telemetry.battery + '%' }} /></span>
      <b>{telemetry.battery}%</b>
    </span>
    : <span className="mdm-muted">—</span>;
}

function SetupChecklist({ device }) {
  const telemetry = device.telemetry;
  const items = [
    ['홈페이지 등록 코드 입력', device.paired_at],
    ['Android 기기 소유자 연결', device.owner],
    ['Android 화면 잠금 설정', telemetry?.secureScreen],
    ['원격 잠금 권한 승인', telemetry?.lockPermission],
    ['운영자 암호 만들기', telemetry?.kioskReady],
  ];
  if (items.every(([, done]) => Boolean(done))) return null;
  return <div className="mdm-setup">
    <h3>동아리 기기 초기 설정</h3>
    <ol>{items.map(([label, done]) => <li key={label}>
      <Badge state={done ? '온라인' : '대기'}>{done ? '완료' : '대기'}</Badge><span>{label}</span>
    </li>)}</ol>
  </div>;
}

export default function DeviceAdmin({ data, refresh, notify }) {
  const [label, setLabel] = useState('');
  const [newKiosk, setNewKiosk] = useState(true);
  const [pairing, setPairing] = useState(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [confirmation, setConfirmation] = useState('');
  const [selection, setSelection] = useState('');
  const [filter, setFilter] = useState('전체');
  const [now, setNow] = useState(Date.now);
  const refreshRef = useRef(refresh);
  useEffect(() => { refreshRef.current = refresh; }, [refresh]);
  useEffect(() => {
    const interval = setInterval(() => {
      setNow(Date.now());
      if (document.visibilityState === 'visible') refreshRef.current();
    }, 15_000);
    return () => clearInterval(interval);
  }, []);

  const devices = data.devices || [];
  const rows = devices.map(device => ({ device, state: connectivity(device, now) }));
  const visible = rows.filter(row => filter === '전체' || row.state === filter);
  const active = visible.find(row => row.device.id === selection) || visible[0];
  const device = active?.device;
  const telemetry = device?.telemetry;
  const advanced = device?.agent_version >= 2;
  const activePairing = pairing && Date.parse(pairing.expiresAt) > now && !devices.some(
    entry => entry.id === pairing.id && entry.paired_at,
  ) ? pairing : null;
  const pendingLock = Boolean(device?.lock_requested_at && !device.lock_applied_at
    && now - Date.parse(device.lock_requested_at) < 30 * 60_000);
  const lockReady = device?.owner && advanced && telemetry?.secureScreen && telemetry?.lockPermission;
  const detailed = device?.agent_version >= 3;

  async function submit(path, method, body, done) {
    setBusy(true);
    setError('');
    try {
      const response = await api(path, { method, body });
      done?.(response);
      await refresh();
    } catch (problem) {
      setError(problem.message);
    } finally {
      setBusy(false);
    }
  }

  function createCode(event) {
    event.preventDefault();
    if (!label.trim()) return;
    return submit(PATH + '/codes', 'POST', { label, kioskEnabled: newKiosk }, result => {
      setPairing({ ...result, label: label.trim() });
      setSelection(result.id || '');
      setFilter('전체');
      setLabel('');
    });
  }

  async function copyCode() {
    try {
      await navigator.clipboard.writeText(activePairing.code);
      notify('등록 코드를 복사했습니다.');
    } catch {
      setError('코드를 선택해 직접 복사해 주세요.');
    }
  }

  function act(action) {
    if (action === 'lock') {
      return submit(PATH + '/' + device.id + '/lock', 'POST', undefined, () => {
        notify('기기 잠금을 요청했습니다.');
        setConfirmation('');
        setNow(Date.now());
      });
    }
    return submit(PATH + '/' + device.id, 'DELETE', undefined, () => {
      setConfirmation('');
      if (activePairing?.id === device.id) setPairing(null);
      notify('기기 연결을 해제했습니다.');
    });
  }

  return <div className="mdm-console">
    <header className="mdm-header">
      <div><p>KOREA FUN CLUB / IT OPERATIONS</p><h1>기기 운영 센터</h1></div>
      <button className="button secondary" type="button" onClick={refresh} disabled={busy}>새로고침</button>
    </header>
    <div className="mdm-metrics" aria-label="기기 현황">
      {[['등록 기기', rows.filter(row => row.state !== '대기').length],
        ['온라인', rows.filter(row => row.state === '온라인').length],
        ['등록 대기', rows.filter(row => row.state === '대기').length],
        ['사용자 이용 중', devices.filter(entry => entry.telemetry?.session).length]].map(([title, count]) =>
          <div key={title}><span>{title}</span><strong>{count}</strong></div>
      )}
    </div>

    <details className="mdm-enrollment" open={Boolean(activePairing) || undefined}>
      <summary>기기 등록</summary>
      <form className="mdm-enroll-form" onSubmit={createCode}>
        <label>기기 이름<input value={label} onChange={event => setLabel(event.target.value)} placeholder="예: 레이싱 팀 01" maxLength={60} required /></label>
        <label className="mdm-check"><input type="checkbox" checked={newKiosk} onChange={event => setNewKiosk(event.target.checked)} /> 등록 후 전용 앱으로 고정</label>
        <button type="submit" className="button primary" disabled={busy}>일회용 코드 발급</button>
      </form>
      {activePairing && <div className="mdm-code" role="status">
        <div><strong>{activePairing.label}</strong><p>폰에 입력할 일회용 코드 · {fmtDate(activePairing.expiresAt)} 만료</p>
          <input aria-label="일회용 등록 코드" readOnly spellCheck="false" value={activePairing.code} onFocus={event => event.target.select()} />
        </div>
        <button type="button" className="button secondary" onClick={copyCode}>코드 복사</button>
      </div>}
    </details>
    {error && <p className="mdm-error" role="alert">{error}</p>}

    <div className="mdm-layout">
      <section className="mdm-panel mdm-inventory">
        <div className="mdm-panel-head"><h2>기기 목록</h2>
          <label><span className="mdm-sr">연결 상태 필터</span>
            <select value={filter} onChange={event => { setFilter(event.target.value); setConfirmation(''); }}>
              {['전체', '온라인', '오프라인', '대기'].map(item => <option key={item}>{item}</option>)}
            </select>
          </label>
        </div>
        {visible.length ? <ul>{visible.map(({ device: entry, state }) => <li key={entry.id}>
          <button type="button" aria-pressed={device?.id === entry.id} className="mdm-device-select"
            onClick={() => { setSelection(entry.id); setConfirmation(''); setError(''); }}>
            <span className="mdm-device-name"><strong>{entry.label}</strong><small>{entry.model || '등록 코드 발급됨'}</small></span>
            <span className="mdm-device-state"><Badge state={state}>{state}</Badge><Battery telemetry={entry.telemetry} /></span>
          </button>
        </li>)}</ul> : <p className="mdm-empty">{devices.length ? '이 상태의 기기가 없습니다.' : '등록된 동아리 폰이 없습니다.'}</p>}
      </section>

      {device && <section className="mdm-panel mdm-detail">
        <div className="mdm-panel-head">
          <div><h2>{device.label}</h2><p>{device.model || '아직 등록되지 않음'}</p></div>
          <Badge state={active.state}>{active.state}</Badge>
        </div>
        {device.paired_at ? <>
          <dl className="mdm-telemetry">
            <div><dt>배터리</dt><dd><Battery telemetry={telemetry} /></dd><small>{HEALTH[telemetry?.health] || '상태 미수신'}{telemetry?.temperature != null ? ` · ${(telemetry.temperature / 10).toFixed(1)} °C` : ''}</small></div>
            <div><dt>전원</dt><dd>{CHARGE[telemetry?.charge] || '—'}</dd><small>{device.last_seen ? fmtDate(device.last_seen) : '동기화 대기'}</small></div>
            <div><dt>무선 연결</dt><dd>{telemetry?.wifiOn == null ? '—' : telemetry.wifiOn ? 'Wi-Fi 켜짐' : 'Wi-Fi 꺼짐'}</dd>
              <small>{telemetry?.bluetoothOn == null ? '블루투스 상태 미수신' : telemetry.bluetoothOn ? '블루투스 켜짐' : '블루투스 꺼짐'}</small></div>
            <div><dt>사용자 세션</dt><dd>{telemetry?.session == null ? '—' : telemetry.session ? '이용 중' : '대기 중'}</dd>
              <small>{device.owner ? '완전 관리 기기' : '기기 소유자 설정 대기'}</small></div>
          </dl>
          {!advanced && <p className="mdm-notice">이 기기는 새 기기 관리 앱 설치 뒤 배터리 정보와 확장 정책을 지원합니다.</p>}
          {advanced && <SetupChecklist device={device} />}
          <dl className="mdm-telemetry">
            <div><dt>Android 및 보안 패치</dt><dd>{telemetry?.androidRelease || '—'}</dd><small>{telemetry?.securityPatch || '정보 미수신'}</small></div>
            <div><dt>남은 내부 저장 공간</dt><dd>{telemetry?.storageFreeMb != null ? telemetry.storageFreeMb.toLocaleString('ko-KR') + ' MB' : '—'}</dd></div>
            <div><dt>기본 잠금화면 연동</dt><dd>{telemetry?.nativeLock ? '완료' : detailed ? '폰에서 설정 대기' : '앱 업데이트 필요'}</dd></div>
            <div><dt>기기 관리 앱</dt><dd>{telemetry?.versionName || '—'}</dd><small>{UPDATE_STATE[telemetry?.updateStatus] || '상태 미수신'}</small></div>
          </dl>
          <div className="mdm-policy-head"><h3>기기 정책</h3><small>기기가 동기화할 때 적용</small></div>
          <div className="mdm-policies">
            {POLICIES.map(([key, column, reported, title, description]) => {
              const actual = key === 'disableCamera' ? device[reported] : telemetry?.[reported];
              const desired = Boolean(device[column]);
              const allowed = device.owner && (advanced || key === 'disableCamera');
              let status = !allowed ? '설정 대기' : actual == null || actual !== desired ? '동기화 대기' : desired ? '적용됨' : '꺼짐';
              if (key === 'kioskEnabled' && desired && telemetry?.maintenance) status = '정비 중';
              else if (key === 'kioskEnabled' && desired && !telemetry?.kioskReady && allowed) status = '운영자 암호 대기';
              return <div className="mdm-policy" key={key}>
                <div><b>{title}</b><p>{description}</p></div>
                <small>{status}</small>
                <button className="mdm-switch" type="button" role="switch" aria-label={title} aria-checked={desired}
                  disabled={busy || !allowed} onClick={() => submit(PATH + '/' + device.id, 'PATCH', { [key]: !desired })}><span /></button>
              </div>;
            })}
          </div>
          {detailed && <div className="mdm-policies">
            {CONTROL_GROUPS.map(([group, controls]) => <section key={group}>
              <div className="mdm-policy-head"><h3>{group}</h3></div>
              {controls.map(([key, column, title]) => {
                const inherited = device.files_restricted && CONTROL_GROUPS[0][1].some(([fileKey]) => fileKey === key);
                const actual = telemetry?.applied?.[key];
                const desired = Boolean(device[column]);
                const status = inherited ? '파일 반출 정책으로 제한' : actual == null || actual !== desired ? '동기화 대기' : actual ? '차단됨' : '허용';
                return <div className="mdm-policy" key={key}>
                  <b>{title}</b><small>{status}</small>
                  <button className="mdm-switch" type="button" role="switch" aria-label={title + ' 차단'} aria-checked={desired || inherited}
                    disabled={busy || !device.owner || inherited}
                    onClick={() => submit(PATH + '/' + device.id, 'PATCH', { [key]: !desired })}><span /></button>
                </div>;
              })}
            </section>)}
            <section>
              <div className="mdm-policy-head"><h3>화면 잠금과 업데이트</h3></div>
              <div className="mdm-policy mdm-policy-select">
                <label htmlFor="mdm-timeout"><b>화면 잠금 최대 대기 시간</b></label>
                <small>{telemetry?.applied?.screenTimeout === device.screen_timeout ? '적용됨' : '동기화 대기'}</small>
                <select id="mdm-timeout" value={device.screen_timeout ?? 0}
                  disabled={busy || !lockReady}
                  onChange={event => submit(PATH + '/' + device.id, 'PATCH', { screenTimeout: Number(event.target.value) })}>
                  {[[0,'Android 기본'],[30,'30초'],[60,'1분'],[120,'2분'],[300,'5분'],[600,'10분']].map(([value,title]) =>
                    <option key={value} value={value}>{title}</option>)}
                </select>
              </div>
              <div className="mdm-policy">
                <b>기기 관리 앱 자동 업데이트</b><small>{UPDATE_STATE[telemetry?.updateStatus] || '상태 미수신'}</small>
                <button className="mdm-switch" type="button" role="switch" aria-label="기기 관리 앱 자동 업데이트" aria-checked={device.auto_update === true}
                  disabled={busy || !device.owner}
                  onClick={() => submit(PATH + '/' + device.id, 'PATCH', { autoUpdate: !device.auto_update })}><span /></button>
              </div>
            </section>
          </div>}
          {!detailed && advanced && <p className="mdm-notice">기기 관리 앱 2.2부터 세부 정책, 잠금화면 연동, 자동 업데이트를 사용할 수 있습니다.</p>}
          <div className="mdm-actions">
            <button type="button" className="button primary" disabled={busy || !lockReady || pendingLock}
              onClick={() => setConfirmation('lock')}>{pendingLock ? '잠금 응답 대기' : '기기 잠금'}</button>
            <small>{device.lock_applied_at ? '최근 잠금 ' + fmtDate(device.lock_applied_at)
              : device.lock_requested_at && !pendingLock ? '이전 잠금 요청 만료'
                : !telemetry?.secureScreen ? '기기에서 Android 화면 잠금 암호를 먼저 설정하세요.'
                  : !telemetry?.lockPermission ? '기기 앱에서 원격 잠금 권한을 승인하세요.' : ''}</small>
          </div>
        </> : <>
          <p className="mdm-empty">등록 코드는 {fmtDate(device.expires_at)}까지 사용할 수 있습니다.</p>
          <SetupChecklist device={device} />
        </>}
        <footer className="mdm-detail-footer">
          {confirmation ? <div className="mdm-confirm">
            <p>{confirmation === 'lock' ? '잠금 명령을 보내면 이 폰은 Android 화면 잠금 암호로 다시 열어야 합니다.' : '기기의 관리 연결을 해제할까요?'}</p>
            <button type="button" className="button primary" onClick={() => act(confirmation)} disabled={busy}>{confirmation === 'lock' ? '잠금 요청' : '해제 확인'}</button>
            <button type="button" className="button secondary" onClick={() => setConfirmation('')} disabled={busy}>취소</button>
          </div> : <button type="button" className="button secondary" disabled={busy} onClick={() => setConfirmation('revoke')}>
            {device.paired_at ? '관리 연결 해제' : '등록 취소'}</button>}
        </footer>
      </section>}
    </div>
  </div>;
}
