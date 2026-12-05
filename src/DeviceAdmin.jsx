import React, { useState } from 'react';
import { api, fmtDate } from './api.js';

export default function DeviceAdmin({ data, refresh, notify }) {
  const [label, setLabel] = useState('');
  const [pairing, setPairing] = useState(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [revoking, setRevoking] = useState(null);
  const devices = data.devices || [];

  async function submit({ path, method, body, done }) {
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
    return submit({
      path: '/api/admin/mdm/codes', method: 'POST', body: { label },
      done: result => {
        setPairing({ ...result, label: label.trim() });
        setLabel('');
      },
    });
  }

  async function copyCode() {
    try {
      await navigator.clipboard.writeText(pairing.code);
      notify('등록 코드를 복사했습니다.');
    } catch {
      setError('코드를 선택해 직접 복사해 주세요.');
    }
  }

  return <div className="dashboard-content">
    <section className="welcome-card admin-welcome">
      <div><h1>K.F.C. 기기 관리</h1><p>동아리 폰을 등록하고 Android 정책 적용 상태를 확인하세요.</p></div>
    </section>
    <section className="surface admin-shortcuts">
      <div className="section-heading"><h2>동아리 폰 등록</h2></div>
      <form className="group-admin-form" onSubmit={createCode}>
        <label>기기 이름 <input value={label} onChange={event => setLabel(event.target.value)} placeholder="예: 레이싱 팀 01" maxLength={60} required /></label>
        <button type="submit" className="button primary" disabled={busy}>일회용 코드 발급</button>
      </form>
      {pairing && <div className="application-card" role="status">
        <div><strong>{pairing.label}</strong><p>폰의 K.F.C. 기기 관리 앱에서 입력하세요. {fmtDate(pairing.expiresAt)} 만료</p>
          <input aria-label="일회용 등록 코드" size={32} readOnly value={pairing.code} onFocus={event => event.target.select()} />
        </div>
        <button type="button" className="button secondary" onClick={copyCode}>코드 복사</button>
      </div>}
      {error && <p role="alert">{error}</p>}
    </section>
    <section className="surface admin-shortcuts">
      <div className="section-heading"><h2>관리 기기</h2><button type="button" className="button secondary" onClick={refresh} disabled={busy}>새로고침</button></div>
      {devices.length === 0 && <p className="muted">등록된 동아리 폰이 없습니다.</p>}
      {devices.map(device => <article className="application-card" key={device.id}>
        <div>
          <h3>{device.label}</h3>
          {device.paired_at ? <>
            <p>{device.model} · {device.owner ? '기기 소유자 설정됨' : '기기 소유자 설정 대기'}</p>
            <p className="muted">최근 연결 {fmtDate(device.last_seen)}</p>
            <p className="muted">카메라 정책 {device.disable_camera === device.camera_applied ? (device.camera_applied ? '제한 중' : '사용 가능') : '적용 대기'}</p>
          </> : <p className="muted">등록 대기 · {fmtDate(device.expires_at)} 만료</p>}
        </div>
        <div className="shortcut-grid">
          {device.paired_at && <button type="button" className="button secondary" disabled={busy || !device.owner} onClick={() => submit({
            path: '/api/admin/mdm/' + device.id, method: 'PATCH', body: { disableCamera: !device.disable_camera },
          })}>{device.disable_camera ? '카메라 허용' : '카메라 제한'}</button>}
          {revoking === device.id ? <>
            <button type="button" className="button primary" disabled={busy} onClick={() => submit({
              path: '/api/admin/mdm/' + device.id, method: 'DELETE',
              done: () => { setRevoking(null); setPairing(previous => previous?.label === device.label ? null : previous); },
            })}>해제 확인</button>
            <button type="button" className="button secondary" disabled={busy} onClick={() => setRevoking(null)}>취소</button>
          </> : <button type="button" className="button secondary" disabled={busy} onClick={() => setRevoking(device.id)}>
            {device.paired_at ? '연결 해제' : '등록 취소'}
          </button>}
        </div>
      </article>)}
    </section>
  </div>;
}
