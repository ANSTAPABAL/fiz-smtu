let students = [];
let achievements = [];
let physicalTests = [];
let summary = {};
let activeGroup = localStorage.getItem('fkis-active-group') || '0905';
let selectedStudentId = null;
let selectedAchievementId = null;
let activeDiscipline = '';
let attendanceRoster = [];
let attendanceRequest = 0;
let attendanceReady = false;
let activeLessonType = '';
let studentFilter = 'all';
let selectedRole = 'Преподаватель кафедры ФВ';
const teacherRoleTitle = 'Преподаватель кафедры ФВ (тренер ССК «Армада»)';
const armadaGroupReportTitle = 'Сводная таблица ССК «Армада» по учебным группам';
const armadaSportReportTitle = 'Сводные данные ССК «Армада» по спортивным направлениям';
const sportsAttendance = ['Сборная команда','Спортивная секция'];
let appSession = null;
let studentData = null;
const GTO_STAGE_LABELS=['I ступень (6–7 лет)','II ступень (8–9 лет)','III ступень (10–11 лет)','IV ступень (12–13 лет)','V ступень (14–15 лет)','VI ступень (16–17 лет)','VII ступень (18–19 лет)','VIII ступень (20–24 года)','IX ступень (25–29 лет)','X ступень (30–34 года)','XI ступень (35–39 лет)','XII ступень (40–44 года)','XIII ступень (45–49 лет)','XIV ступень (50–54 года)','XV ступень (55–59 лет)','XVI ступень (60–64 года)','XVII ступень (65–69 лет)','XVIII ступень (70 лет и старше)'];
const $ = selector => document.querySelector(selector);
const initials = name => name.split(/\s+/).map(part => part[0]).join('').slice(0, 2);
const shortName = name => name.split(/\s+/).slice(0, 2).join(' ');
const todayLocal = () => { const now=new Date(); return `${now.getFullYear()}-${String(now.getMonth()+1).padStart(2,'0')}-${String(now.getDate()).padStart(2,'0')}`; };
const escapeHtml = value => String(value ?? '').replace(/[&<>"']/g, char => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[char]));
const isoDate = value => {
  if (!value) return '';
  if (/^\d{4}-\d{2}-\d{2}$/.test(value)) return value;
  const match = String(value).match(/^(\d{2})\.(\d{2})\.(\d{4})$/);
  return match ? `${match[3]}-${match[2]}-${match[1]}` : '';
};
const displayDate = value => {
  const date = isoDate(value);
  return date ? date.split('-').reverse().join('.') : (value || '—');
};
function gtoStageFromBirth(birthDate, referenceDate=todayLocal()) {
  const birth=new Date(`${isoDate(birthDate)}T00:00:00`), reference=new Date(`${isoDate(referenceDate)}T00:00:00`);
  if(Number.isNaN(birth.getTime())||Number.isNaN(reference.getTime())||birth>reference)return '';
  let age=reference.getFullYear()-birth.getFullYear();
  if(reference.getMonth()<birth.getMonth()||(reference.getMonth()===birth.getMonth()&&reference.getDate()<birth.getDate()))age--;
  const bands=[[6,7],[8,9],[10,11],[12,13],[14,15],[16,17],[18,19],[20,24],[25,29],[30,34],[35,39],[40,44],[45,49],[50,54],[55,59],[60,64],[65,69],[70,150]];
  const index=bands.findIndex(([min,max])=>age>=min&&age<=max);
  return index<0?'':GTO_STAGE_LABELS[index];
}
function replaceGtoInput(id) {
  const input=$('#'+id);
  if(!input||input.tagName==='SELECT')return;
  const select=document.createElement('select'); select.id=id;
  select.innerHTML='<option value="">Выберите возрастную ступень</option>'+GTO_STAGE_LABELS.map(stage=>`<option>${escapeHtml(stage)}</option>`).join('');
  input.replaceWith(select);
}
function addEventStatusFields() {
  for (const [id, className, before] of [
    ['achievementEventStatus','achievement-field','#achievementResult'],
    ['editAchievementEventStatus','edit-achievement-field','#editAchievementResult']
  ]) {
    if ($('#'+id)) continue;
    const label=document.createElement('label'); label.className=className; label.dataset.for='event'; label.hidden=true; label.textContent='Статус спортивного мероприятия';
    const input=document.createElement('input'); input.id=id; input.placeholder='Например, Спартакиада СПбГМТУ';
    label.append(input); $(before).parentElement.insertBefore(label,$(before));
  }
}
async function api(url, method = 'GET', body) {
  const response = await fetch(url, {method, headers:{'Content-Type':'application/json'}, body:body && JSON.stringify(body)});
  if (response.status === 401 && !location.pathname.startsWith('/login')) { location.assign('/login'); throw new Error('Сессия завершена. Войдите снова.'); }
  if (!response.ok) {
    let message = 'Ошибка запроса';
    try { message = (await response.json()).error || message; } catch {}
    throw new Error(message);
  }
  return response.json();
}
function toast(message) {
  $('#toast').textContent = message;
  $('#toast').classList.add('show');
  setTimeout(() => $('#toast').classList.remove('show'), 2800);
}
function statusClass(value) {
  const v = String(value || '').toLowerCase();
  if (['зачет', 'действующий', 'подтверждено', 'включен'].includes(v)) return 'good';
  if (['не зачет', 'не действует', 'исключен'].includes(v)) return 'bad';
  return 'warn';
}
function categoryKey(category) {
  const c = String(category || '').toLowerCase();
  if (c.includes('гто')) return 'gto';
  if (c.includes('разряд') || c.includes('звание')) return 'rank';
  if (c.includes('сборная')) return 'team';
  if (c.includes('секция') && !c.includes('сборная')) return 'section';
  if (c.includes('мероприят')) return 'event';
  return 'other';
}
function updateGroupLabels() {
  const label = window.groupDisplayName?.(activeGroup) || activeGroup;
  document.querySelectorAll('[data-group-label]').forEach(node => node.textContent = label);
  const groupName = $('#topGroupName');
  if (groupName) groupName.textContent = label;
}
window.updateGroupLabels = updateGroupLabels;
const workspaceSections = {
    "Преподаватель кафедры ФВ":[[
      ['attendance','Посещаемость занятий'], ['physical','Физическая подготовленность'], ['attestation','Аттестация студента']
    ],[['teacherResults','Сводные данные учебной (спортивной) деятельности']]],
    "Сотрудник ССК «Армада»":[[
      ['achievements','Спортивный разряд (звание)','rank'], ['achievements','ВФСК «ГТО»','gto'],
      ['achievements','Сборная команда','team'], ['achievements','Спортивная секция','section'],
      ['achievements','Спортивное мероприятие','event']
    ],[['armadaResults',armadaGroupReportTitle],['achievements',armadaSportReportTitle]]],
    "Студент":[[['studentPortal','Группа здоровья и элективная дисциплина']], [['studentPortal','Карточка студента']]],
    "Ответственный исполнитель кафедры ФВ":[[
      ['approvals','Проверка и утверждение регистрации студента','','profile'],
      ['approvals','Утверждение группы здоровья и элективной дисциплины ФКиС','','health_elective']
    ],[['reports','Сводные данные']]]
};
let studentPortalRequest;
let groupLoadRequest = 0;
function showRole() {
  const [input, results] = workspaceSections[selectedRole];
  const openMode = [...$('#roleHomeActions').querySelectorAll('details')].findIndex(section=>section.open);
  const title = selectedRole === 'Преподаватель кафедры ФВ' ? teacherRoleTitle : selectedRole;
  $('#roleButton').textContent = title;
  $('#roleMenu').hidden = true;
  $('#roleButton').setAttribute('aria-expanded', 'false');
  $('#rolePicker').hidden = appSession.auth_enabled;
  $('#roleHomeTitle').textContent = title;
  $('#roleHomeActions').innerHTML = [
    ['ВВОД ДАННЫХ',input], ['РЕЗУЛЬТАТЫ',results]
  ].map(([title, actions], index)=>`<details name="role-workflow" class="panel role-mode"${index===openMode?' open':''}><summary>${title}</summary>
    <div class="role-home-actions">${actions.map(([view,label,category,field])=>
      `<button class="role-action-card" data-go="${view}" data-mode="${index}" data-kind="${category||''}" data-field="${field||''}"><span>${escapeHtml(label)}</span><b>Открыть раздел →</b></button>`
    ).join('')}</div></details>`).join('');
  if ($('#addStudent')) $('#addStudent').hidden=selectedRole!=="Ответственный исполнитель кафедры ФВ";
}
function render() {
  const displayedGroup = window.groupDisplayName?.(activeGroup) || activeGroup;
  $('#studentsBody').innerHTML = students.map((student, index) => `<tr><td>${index + 1}</td><td><div class="student-cell"><span class="avatar">${escapeHtml(initials(student.name))}</span><div><b>${escapeHtml(student.name)}</b><small>${escapeHtml(displayedGroup)}${student.isu_id ? ` · ИСУ ${escapeHtml(student.isu_id)}` : ''}</small></div></div></td><td>${escapeHtml(student.health || 'не указана')}</td><td><span class="status ${Number(student.attendance) < 70 && Number(student.attendance) > 0 ? 'bad' : Number(student.attendance) >= 70 ? 'good' : 'warn'}">${Number(student.attendance) > 0 ? `${student.attendance}%` : 'нет данных'}</span></td><td><span class="status ${statusClass(student.theory)}">${escapeHtml(student.theory || 'не указано')}${student.theory_date ? `<small class="date-note">${displayDate(student.theory_date)}</small>` : ''}</span></td><td><span class="status ${statusClass(student.practice)}">${escapeHtml(student.practice || 'не указано')}</span></td><td><button class="detail-button" data-student="${student.id}">Карточка</button></td></tr>`).join('');
  $('#healthBody').innerHTML=students.map((student,index)=>`<tr><td>${index+1}</td><td><b>${escapeHtml(student.name)}</b></td><td><select data-health-student="${student.id}" aria-label="Группа здоровья: ${escapeHtml(student.name)}"><option value="" ${!['основная','подготовительная','специальная'].includes(String(student.health).toLowerCase())?'selected':''}>Выберите группу здоровья</option>${['основная','подготовительная','специальная'].map(value=>`<option ${String(student.health).toLowerCase()===value?'selected':''}>${value}</option>`).join('')}</select></td><td><button class="detail-button" data-save-health="${student.id}">Сохранить</button></td></tr>`).join('')||'<tr><td colspan="4" class="empty-state">Список группы пуст.</td></tr>';
  $('#achievementBody').innerHTML = achievements.filter(item=>item.source==='armada' ||
    (!item.source && item.details !== 'До поступления в вуз' && item.category !== 'Спортивное достижение')).map(item => {
    const key = categoryKey(item.category);
    const sportOrEvent = key === 'rank' ? item.sport_type : key === 'team' ? item.team_name : key === 'section' ? item.sport_type : key === 'event' ? [item.details,item.event_status].filter(Boolean).join(' · ') : '';
    const distinction = key === 'gto' ? `${item.distinction || ''}${item.age_group ? ` · ${item.age_group}` : ''}` : key === 'rank' ? item.distinction : key === 'team' || key === 'section' ? item.status : [item.participant_role,item.event_result].filter(Boolean).join(' · ');
    return `<tr><td><b>${escapeHtml(item.name)}</b></td><td>${escapeHtml(item.category)}</td><td>${escapeHtml(sportOrEvent || '—')}</td><td>${escapeHtml(distinction || item.details || '—')}</td><td>${escapeHtml(displayDate(item.record_date))}</td><td>${item.document_name ? `<a class="document-link" href="/api/achievement-document/${item.id}">${escapeHtml(item.document_name)}</a>` : '—'}</td><td><span class="status ${statusClass(item.status)}">${escapeHtml(item.status)}</span></td><td>${item.category === 'Спортивное достижение' ? '—' : `<button class="detail-button" data-achievement="${item.id}">Изменить</button>`}</td></tr>`;
  }).join('');
  $('#attentionList').innerHTML = students.filter(student => Number(student.attendance) > 0 && Number(student.attendance) < 70).map(student => `<div class="attention-row"><span class="avatar">${escapeHtml(initials(student.name))}</span><div><b>${escapeHtml(shortName(student.name))}</b><small>${escapeHtml(window.groupDisplayName?.(activeGroup) || activeGroup)}</small></div><span class="attendance-score">${student.attendance}%</span></div>`).join('') || '<p class="empty-state">Нет студентов с посещаемостью ниже 70%.</p>';
  const studentOptions = students.map(student => `<option value="${student.id}" data-birth="${escapeHtml(student.birth_date||'')}">${escapeHtml(student.name)}</option>`).join('');
  $('#achievementStudent').innerHTML = studentOptions;
  $('#studentListSummary').textContent = `${students.length} студентов · список из ИСУ`;
  $('#filterAll').textContent = `Все · ${students.length}`;
  $('#filterCredit').textContent = `Зачет · ${students.filter(s => s.practice === 'зачет').length}`;
  $('#filterAttention').textContent = `Внимание · ${students.filter(s => Number(s.attendance) > 0 && Number(s.attendance) < 70).length}`;
  renderPhysical();
  renderStats();
  renderGroupRoster();
  applyStudentFilter();
}
function renderGroupRoster() {
  const assessment = fitnessData?.group === activeGroup ? fitnessData : null;
  $('#groupRosterBody').innerHTML=students.map((student,index)=>{
    const assessed = assessment?.students.find(row=>row.id===student.id);
    const training = assessment?.sport_attendance.filter(row=>row.student_id===student.id) || [];
    const records=achievements.filter(item=>Number(item.student_id)===Number(student.id));
    const active=records.filter(item=>!['исключен','не действует'].includes(String(item.status).toLowerCase()));
    const teams=active.filter(item=>categoryKey(item.category)==='team').map(item=>item.team_name||item.details).filter(Boolean);
    const gto=active.filter(item=>categoryKey(item.category)==='gto').map(item=>item.distinction).filter(Boolean);
    const ranks=active.filter(item=>categoryKey(item.category)==='rank').map(item=>item.distinction).filter(Boolean);
    const events=records.filter(item=>categoryKey(item.category)==='event');
    const achievement=events.map(item=>[item.details,item.event_result||item.participant_role].filter(Boolean).join(': ')).filter(Boolean);
    const initialsName=student.name.split(/\s+/).map((part,i)=>i?`${part[0]}.`:part).join(' ');
    return `<tr><td>${index+1}</td><td><button class="detail-button" data-student="${student.id}">${escapeHtml(initialsName)}</button></td><td>${escapeHtml(student.health||'не указана')}</td><td>${escapeHtml(assessed?.theory_grade ? fitnessGrade(assessed.theory_grade) : student.theory||'не указано')}</td><td>${escapeHtml(student.practice||'не указано')}</td><td>${escapeHtml(assessed?.credit_grade ? fitnessGrade(assessed.credit_grade) : '—')}</td><td>${escapeHtml(teams.join(', ')||'—')}</td><td>${escapeHtml(trainingAttendance(training,'Сборная команда'))}</td><td>${escapeHtml(trainingAttendance(training,'Спортивная секция'))}</td><td>${escapeHtml(gto.join(', ')||'—')}</td><td>${escapeHtml(ranks.join(', ')||'—')}</td><td>${escapeHtml(achievement.join('; ')||'—')}</td><td>${events.filter(item=>item.participant_role==='Участник').length}</td><td>${events.filter(item=>item.participant_role==='Волонтер').length}</td><td><button class="detail-button" data-student="${student.id}" aria-label="Подробнее о студенте ${escapeHtml(student.name)}">Подробнее</button></td></tr>`;
  }).join('')||'<tr><td colspan="15" class="empty-state">Список группы пуст.</td></tr>';
}
function renderPhysical() {
  const position = new Map(students.map((student, index) => [student.id, index + 1]));
  $('#physicalBody').innerHTML = physicalTests.map(item => `<tr><td>${position.get(item.student_id) || '—'}</td><td>${escapeHtml(item.name)}</td><td>${escapeHtml(item.test_category||'не указано')}</td><td>${escapeHtml(item.exercise)}</td><td>${escapeHtml(item.result)}</td><td>${escapeHtml(displayDate(item.record_date))}</td><td><button class="detail-button" data-legacy-test="${item.id}">Изменить</button></td></tr>`).join('') || '<tr><td colspan="7" class="empty-state">Результаты испытаний пока не внесены.</td></tr>';
}
function renderStats() {
  const total = students.length;
  const avg = total ? Math.round(students.reduce((sum, student) => sum + Number(student.attendance || 0), 0) / total) : 0;
  const attendanceHasData = Number(summary.attendance?.lessons || 0) > 0;
  const practice = students.filter(student => student.practice === 'зачет').length;
  const pct = value => total ? `${Math.round(value / total * 100)}%` : '—';
  $('#metricStudents').textContent = total;
  $('#metricAttendance').textContent = attendanceHasData ? `${avg}%` : '—';
  $('#metricCredit').textContent = students.some(student => student.practice !== 'не указано') ? `${practice} / ${total}` : '—';
  $('#metricCreditShare').textContent = students.some(student => student.practice !== 'не указано') ? `${pct(practice)} группы` : 'оценки еще не внесены';
  $('#metricAttention').textContent = students.filter(student => Number(student.attendance) > 0 && Number(student.attendance) < 70).length;
  const bars = (window.attendanceTrend || []).slice(0, 7).reverse();
  $('#attendanceBars').innerHTML = bars.length ? bars.map(row => {
    const percent = row.total ? Math.round(row.present / row.total * 100) : 0;
    return `<div title="${escapeHtml(displayDate(row.lesson_date))}: ${percent}%"><i style="height:${Math.max(3,percent)}%"></i><span>${escapeHtml(displayDate(row.lesson_date).slice(0,5))}</span></div>`;
  }).join('') : '<p class="empty-state">График появится после сохранения отметок посещаемости.</p>';
}
async function renderConsolidated() {
  const executor = selectedRole === 'Ответственный исполнитель кафедры ФВ';
  $('#consolidatedBody').closest('article').hidden = executor;
  $('#exportReport').hidden = executor;
  $('#groupHealthSummary').hidden = !executor;
  $('#groupHealthDetails').hidden = true;
  if (executor) {
    const tbody = $('#groupHealthSummary tbody');
    tbody.innerHTML = '<tr><td colspan="5" class="empty-state">Загружаем сводку…</td></tr>';
    const {rows} = await api('/api/group-health-summary');
    tbody.innerHTML = rows.map(row=>{
      const percent = count => `${Math.round(100 * Number(count) / Number(row.total))}% (${count} из ${row.total})`;
      const cells = [row.group_name,row.total,percent(row.health_approved),percent(row.elective_approved)];
      return `<tr>${cells.map(value=>`<td>${escapeHtml(value)}</td>`).join('')}<td><button class="detail-button" data-health-group="${escapeHtml(row.group_code)}" data-group-name="${escapeHtml(row.group_name)}" aria-label="Подробнее о группе ${escapeHtml(row.group_name)}">Подробнее</button></td></tr>`;
    }).join('') || '<tr><td colspan="5" class="empty-state">Группы пока не загружены.</td></tr>';
    return;
  }
  const {rows}=await api('/api/consolidated');
  $('#consolidatedBody').innerHTML=rows.map(row=>`<tr class="summary-${escapeHtml(row.level)}">${[row.label,row.total,row.main_health,row.prep_health,row.special_health,row.theory_credit,row.theory_no_credit,row.practice_credit,row.practice_no_credit,row.overall_grade||'—',row.teams,row.gto_gold,row.gto_silver,row.gto_bronze,row.gto_none,row.ms,row.kms,row.rank1,row.rank2,row.rank3,row.rank_none,row.sport_achievements,row.participants,row.volunteers].map(value=>`<td>${escapeHtml(value)}</td>`).join('')}</tr>`).join('')||'<tr><td colspan="24" class="empty-state">Данных пока нет.</td></tr>';
}
let healthDetailsRequest = 0;
async function openHealthDetails(button) {
  const request = ++healthDetailsRequest;
  const tbody = $('#groupHealthDetails tbody');
  $('#groupHealthTitle').textContent = `Студенты группы ${button.dataset.groupName}`;
  $('#groupHealthSummary').hidden = true;
  $('#groupHealthDetails').hidden = false;
  tbody.innerHTML = '<tr><td colspan="4" class="empty-state">Загружаем список…</td></tr>';
  $('#backToHealthSummary').focus();
  let rows;
  try {
    ({rows} = await api(`/api/group-health-summary?group=${encodeURIComponent(button.dataset.healthGroup)}`));
  } catch (error) {
    if (request === healthDetailsRequest) tbody.querySelector('.empty-state').textContent = error.message;
    return;
  }
  if (request !== healthDetailsRequest) return;
  const value = (text, approved) => text && text !== 'не указана'
    ? `${escapeHtml(text)}<br><small>${approved ? 'Утверждено' : 'Не утверждено'}</small>` : '—';
  tbody.innerHTML = rows.map((row,index)=>`<tr><td>${index+1}</td><td>${escapeHtml(row.name)}</td><td>${value(row.health,row.health_approved)}</td><td>${value(row.elective,row.elective_approved)}</td></tr>`).join('')
    || '<tr><td colspan="4" class="empty-state">В группе нет студентов.</td></tr>';
}
function applyStudentFilter() {
  document.querySelectorAll('#studentsBody tr').forEach((row,index) => {
    const student = students[index];
    if (!student) return;
    row.hidden = studentFilter === 'credit' ? student.practice !== 'зачет' : studentFilter === 'attention' ? !(Number(student.attendance)>0 && Number(student.attendance)<70) : false;
  });
  const query = ($('#studentSearch')?.value || '').trim().toLowerCase();
  if (query) document.querySelectorAll('#studentsBody tr').forEach((row,index) => { if (!students[index]?.name.toLowerCase().includes(query)) row.hidden=true; });
}
async function load() {
  const request = ++groupLoadRequest;
  const data = await api(`/api/bootstrap?group=${encodeURIComponent(activeGroup)}`);
  if (request !== groupLoadRequest) return;
  activeGroup = data.group || activeGroup;
  students = (data.students || []).map(student => ({...student,attendance:student.computed_attendance ?? student.attendance}));
  achievements = data.achievements || [];
  physicalTests = data.physical_tests || [];
  summary = data.summary || {};
  $('#groupOrganizerName').value=data.sports_organizer||'';
  window.attendanceTrend = data.attendance_trend || [];
  updateGroupLabels();
  render();
  if ($('#achievements').classList.contains('achievement-entry')) populateAchievementStudents();
}
async function loadStudentPortal() {
  const [data,mine]=await Promise.all([api('/api/student-data'),api('/api/my-submissions')]);
  studentData=data;
  const current = data.health_elective;
  const returned = current?.status === 'Отклонено' ? current : null;
  const choice = returned?.payload || {};
  for (const option of $('#submissionSemester').options) {
    option.disabled = Boolean(data.electives?.[option.value]);
  }
  $('#submissionHealth').value = choice.health || '';
  $('#submissionElective').value = choice.elective || '';
  $('#submissionSemester').value = choice.elective_semester || '';
  $('#existingHealthCertificate').hidden = !returned?.has_health_document;
  $('#submissionHealthDocument').required = !returned?.has_health_document;
  const registrationReturned = !data.registered && data.submission?.status === 'Отклонено';
  $('#correctStudentRegistration').hidden = !registrationReturned;
  $('#healthElectiveForm').hidden = !data.registered || current?.status === 'На проверке';
  $('#submitStudentData').disabled = false;
  $('#studentPortalStatus').textContent = registrationReturned
    ? `Регистрация возвращена: ${data.submission.review_note || 'исправьте заявку'}`
    : !data.registered ? 'Этап 1. Дождитесь подтверждения регистрации.'
    : returned ? `Заявка возвращена: ${returned.review_note || 'исправьте данные'}`
    : current?.status === 'На проверке' ? 'Этап 2. Группа здоровья и электив отправлены на проверку.'
    : current?.status === 'Подтверждено' ? 'Этап 2 подтверждён. Для следующего семестра можно подать новую заявку.'
    : 'Этап 2. Укажите группу здоровья и элективную дисциплину за семестр.';
  $('#studentCardData').innerHTML = data.registered ? renderStudentCard(data)
    : '<p class="empty-state">Карточка появится после подтверждения заявки.</p>';
  $('#mySubmissionList').innerHTML=mine.submissions.map(item=>`<div class="approval-card"><b>${escapeHtml(item.status)}</b><span>${escapeHtml(displayDate(item.created_at))}</span>${item.review_note?`<p>${escapeHtml(item.review_note)}</p>`:''}</div>`).join('')||'<p class="empty-state">Отправленных заявок пока нет.</p>';
}
function openStudentSection(mode) {
  const results = mode === '1';
  $('#studentSubmissionPanel').hidden = results;
  $('#studentCardData').closest('article').hidden = !results;
  $('#studentPortal h1').textContent = results ? 'Карточка студента' : 'Группа здоровья и элективная дисциплина';
}
let approvalKind = 'profile', approvalRequest = 0;
async function loadApprovals() {
  const request = ++approvalRequest;
  $('#approvalList').innerHTML = '<article class="panel empty-state">Загружаем заявки…</article>';
  const {submissions}=await api(`/api/pending-submissions?kind=${approvalKind}`);
  if (request !== approvalRequest) return;
  $('#approvalList').innerHTML=submissions.map(item=>{
    const p=item.payload||{};
    const profile = p.kind === 'profile' ? [
      ['Группа',item.group_name||p.group_code], ['Факультет',p.faculty], ['Курс',p.course],
      ['Дата рождения',displayDate(p.birth_date)], ['Группа здоровья',p.health],
      ['Вид спорта до поступления',p.sport_before], ['Разряд до поступления',p.prior_rank],
      ['ГТО до поступления',p.prior_gto], ['Элективная дисциплина',p.elective],
      ['Семестр',p.elective_semester], ['Согласие на обработку',p.personal_data_consent?'Дано':'—']
    ] : [];
    const study = p.kind === 'health_elective' ? [['ФИО',item.student_name],['Группа',item.group_name],['Группа здоровья',p.health],['Элективная дисциплина',p.elective],['Семестр',p.elective_semester]] : [];
    const fields = [['Электронная почта',item.email], ...profile, ...study,
      ['Достижение', p.achievement_text || [p.category,p.distinction,p.sport_type,p.age_group,p.team_name,p.section,p.event_name,p.event_status,p.participant_role,p.event_result].filter(Boolean).join(' · ')]];
    const details = fields.filter(([,value])=>value).map(([label,value])=>`<div><span>${label}</span><b>${escapeHtml(value)}</b></div>`).join('');
    const pdf = `/api/submission-document/${item.id}`;
    return `<article class="panel approval-card"><p class="eyebrow">Заявка №${item.id} · ${escapeHtml(displayDate(item.created_at))}</p><h2>${escapeHtml(p.kind==='health_elective'?'Группа здоровья и элективная дисциплина':p.name||p.category||'Регистрация студента')}</h2><div class="detail-grid">${details}${item.has_prior_document?`<div><a href="${pdf}?kind=prior">Скачать документ о разряде до поступления</a></div>`:''}${item.has_gto_document?`<div><a href="${pdf}?kind=gto">Скачать документ о знаке ГТО</a></div>`:''}${item.has_health_document?`<div><a href="${pdf}?kind=health">Скачать справку о группе здоровья</a></div>`:''}${item.has_document?`<div><a href="${pdf}">Скачать документ о достижении</a></div>`:''}</div><label>Комментарий (обязателен при отклонении)<textarea id="review-note-${item.id}" rows="2"></textarea></label><div class="modal-actions"><button class="secondary-button" data-review="${item.id}" data-status="Отклонено">Вернуть студенту</button><button class="primary-button" data-review="${item.id}" data-status="Подтверждено">Подтвердить</button></div></article>`;
  }).join('')||'<article class="panel empty-state">Новых заявок на проверку нет.</article>';
}
async function initializeApp() {
  for (let semester=2; semester<=12; semester++) {
    $('#submissionSemester').add(new Option(`${semester} семестр`,semester));
  }
  ['achievementAgeGroup','editAchievementAgeGroup'].forEach(replaceGtoInput);
  $('#achievements').append($('#achievementModal'));
  for (const [prefix, className] of [['achievement','achievement-field'],['editAchievement','edit-achievement-field']]) {
    $(`#${prefix}Section`).closest('label').insertAdjacentHTML('afterend',
      `<label class="${className}" data-for="team section">Семестр<input id="${prefix}Semester" type="number" min="1" max="12" step="1"></label>
       <label class="${className}" data-for="team section">Часов занятий за семестр<input id="${prefix}SemesterHours" type="number" min="0" max="8784" step="any"></label>`);
  }
  addEventStatusFields();
  $('#achievementStudent').addEventListener('change',()=>{const option=$('#achievementStudent').selectedOptions[0];$('#achievementAgeGroup').value=gtoStageFromBirth(option?.dataset.birth,$('#achievementDate').value)||'';});
  $('#achievementDate').addEventListener('change',()=>{const option=$('#achievementStudent').selectedOptions[0];$('#achievementAgeGroup').value=gtoStageFromBirth(option?.dataset.birth,$('#achievementDate').value)||'';});
  $('#editAchievementStudent').addEventListener('change',()=>{const option=$('#editAchievementStudent').selectedOptions[0];$('#editAchievementAgeGroup').value=gtoStageFromBirth(option?.dataset.birth,$('#editAchievementDate').value)||'';});
  appSession=await api('/api/session');
  if (appSession.auth_enabled && !appSession.authenticated) {
    location.replace('/login');
    return;
  }
  if (!workspaceSections[appSession.role]) throw new Error('Не удалось определить роль.');
  selectedRole=appSession.role;
  const signOut=$('#signOut');
  signOut.hidden=!appSession.authenticated;
  signOut.onclick=async()=>{await fetch('/api/logout',{method:'POST'});location.assign('/login');};
  showRole(); go('roleHome');
  $('#workspaceLoading').hidden = true;
  if(selectedRole==='Студент') {
    studentPortalRequest = loadStudentPortal().then(()=>{
      if (studentData.registered) showRole();
    }).catch(()=>{});
  } else {
    load().catch(error=>toast(error.message));
  }
}
window.toast = toast;
window.setActiveGroup = group => {
  if (group !== activeGroup) {
    students = [];
    if ($('#achievements').classList.contains('achievement-entry')) populateAchievementStudents(true);
  }
  activeGroup = group;
  localStorage.setItem('fkis-active-group', group);
  updateGroupLabels();
  if ($('#attendance').classList.contains('active-view') && activeDiscipline && !sportsAttendance.includes(activeDiscipline)) {
    loadAttendance();
  }
  if ($('#physical.active-view, #attestation.active-view, #groupCard.active-view')) loadFitness();
  load().then(()=>toast(`Открыта группа ${window.groupDisplayName?.(group) || group}.`)).catch(()=>toast('Не удалось загрузить данные группы.'));
};
function resetAttendanceFlow() {
  attendanceRequest++;
  attendanceReady = false;
  attendanceRoster = [];
  activeDiscipline = '';
  activeLessonType = '';
  $('#disciplineSelect').value = '';
  $('#confirmDiscipline').disabled = true;
  $('#lessonTopic').value = '';
  $('#lessonTopic').innerHTML='<option value="">Выберите занятие</option>';
  $('#groupPickerRow').hidden = false;
  $('#attendanceSetup').hidden = false;
  $('#attendanceJournal').hidden = true;
  $('#saveAttendance').hidden = true;
  $('#attendanceSubtitle').innerHTML = `Группа <span data-group-label>${escapeHtml(window.groupDisplayName?.(activeGroup) || activeGroup)}</span> · выберите учебную дисциплину или спортивную деятельность`;
}
function go(view, mode, field) {
  const teacherDetails = selectedRole === 'Преподаватель кафедры ФВ' && ['groupCard','students'].includes(view);
  if (!appSession || (view !== 'roleHome' && !teacherDetails && !workspaceSections[selectedRole].flat().some(([section])=>section===view))) return;
  document.querySelectorAll('.view').forEach(section => section.classList.toggle('active-view', section.id === view));
  $('#workspaceReturn').hidden = view === 'roleHome';
  $('#groupPickerRow').hidden = !['dashboard','students','attendance','physical','attestation','achievements','groupCard','health'].includes(view);
  if (['physical','attestation','groupCard'].includes(view)) loadFitness();
  if (view === 'attendance') resetAttendanceFlow();
  if (view === 'reports') renderConsolidated().catch(error=>toast(error.message));
  if (view === 'teacherResults') {
    if (mode === '1') teacherFaculty = '';
    loadTeacherResults();
  }
  if (view === 'armadaResults') loadArmadaResults();
  if (view === 'approvals') {
    approvalKind = field === 'health_elective' ? field : 'profile';
    $('#approvals h1').textContent = workspaceSections[selectedRole][0].find(action=>action[3]===approvalKind)[1];
    loadApprovals().catch(error=>toast(error.message));
  }
  if (view === 'studentPortal') {
    openStudentSection(mode);
    if (!studentData) {
      const loading = studentPortalRequest || Promise.resolve();
      loading.then(async()=>{
        if (!studentData) await loadStudentPortal();
        $('#submitStudentData').disabled = false;
      }).catch(error=>toast(error.message));
    }
  }
  scrollTo({top:0,behavior:'smooth'});
  if (field && view !== 'approvals') requestAnimationFrame(() => {
    const input = document.getElementById(field);
    input?.focus({preventScroll:true});
    input?.scrollIntoView({block:'nearest',behavior:'smooth'});
  });
}
const teacherReportColumns = [
  ['Группа здоровья',['omg','ОМГ'],['pmg','ПМГ'],['smg','СМГ']],
  ['Элективная ФКиС',['ofk','ОФП'],['swimming','Плавание'],['elective_smg','СМГ']],
  ['Спортивные занятия',['team','Сборная команда'],['section','Спортивная секция']],
  ['ВФСК «ГТО»',['gold','Золото'],['silver','Серебро'],['bronze','Бронза'],['gto','Всего']],
  ['Спортивный разряд и звание',['ms','МС'],['kms','КМС'],['rank1','I'],['rank2','II'],['rank3','III'],['rank','Всего']],
  ['Спортивные мероприятия',['athlete','Участник'],['volunteer','Волонтёр']],
  ['Зачёт ФКиС',['credit','Зачёт'],['no_credit','Не зачёт']],
  ['Посещаемость сборной',['team_present','Посещений'],['team_total','Отметок']],
  ['Посещаемость секции',['section_present','Посещений'],['section_total','Отметок']]
];
let teacherReport, teacherReportRequest = 0, teacherReportGroups = false;
let teacherFaculty = '';
function renderTeacherReport(groups) {
  teacherReportGroups = groups;
  const {faculty,totals} = teacherReport;
  const columns = teacherReportColumns.flatMap(([, ...items])=>items);
  const headings = teacherReportColumns.map(([label,...items])=>`<th scope="colgroup" colspan="${items.length}">${label}</th>`).join('');
  const data = groups ? teacherReport.groups : [totals];
  $('#teacherFacultyBack').hidden = !groups;
  $('#teacherResultsTable').hidden = false;
  const course = $('#teacherCourse').value;
  $('#teacherResultsTable').innerHTML = `<table class="teacher-counts">
    <caption class="form-hint">${groups ? 'Учебные группы · ' : 'Итоги · '}${escapeHtml(faculty)}${course ? ` · ${Number(course)} курс` : ''}</caption>
    <thead><tr><th class="report-identity" rowspan="2" scope="col">${groups?'Учебная группа':'Факультет'}</th><th rowspan="2" scope="col">Всего студентов</th>${headings}<th rowspan="2" scope="col">Действие</th></tr>
    <tr>${columns.map(([,label])=>`<th scope="col">${label}</th>`).join('')}</tr></thead>
    <tbody>${data.map(row=>`<tr><th class="report-identity" scope="row">${escapeHtml(groups?row.group_name:faculty)}</th><td>${Number(row.total)}</td>
    ${columns.map(([key])=>`<td>${Number(row[key])}</td>`).join('')}
    <td><button class="detail-button" ${groups?`data-teacher-group="${escapeHtml(row.group_code)}"`:'data-teacher-groups'}>Подробнее</button></td></tr>`).join('') || `<tr><td class="empty-state" colspan="${columns.length+3}">На этом курсе учебных групп пока нет.</td></tr>`}</tbody></table>`;
}
async function loadTeacherResults() {
  const request = ++teacherReportRequest;
  const status = $('#teacherResultsStatus'), table = $('#teacherResultsTable');
  table.hidden = true;
  $('#teacherReportControls').hidden = !teacherFaculty;
  $('#teacherFacultyBack').hidden = true;
  status.textContent = 'Загружаем данные…';
  try {
    if (!teacherFaculty) {
      const {faculties} = await api('/api/teacher-results');
      if (request !== teacherReportRequest) return;
      status.textContent = faculties.length ? '' : 'Факультеты пока не загружены.';
      if (faculties.length) {
        table.innerHTML = `<table><thead><tr><th scope="col">Факультет</th><th scope="col">Действие</th></tr></thead>
          <tbody>${faculties.map(faculty=>`<tr><th scope="row">${escapeHtml(faculty)}</th>
          <td><button class="detail-button" data-teacher-faculty="${escapeHtml(faculty)}" aria-label="Подробнее о факультете: ${escapeHtml(faculty)}">Подробнее</button></td></tr>`).join('')}</tbody></table>`;
        table.hidden = false;
      }
      return;
    }
    const query = new URLSearchParams({faculty:teacherFaculty,course:$('#teacherCourse').value});
    const report = await api(`/api/teacher-results?${query}`);
    if (request !== teacherReportRequest) return;
    teacherReport = report;
    renderTeacherReport(teacherReportGroups);
    status.textContent = '';
  } catch (error) {
    if (request === teacherReportRequest) status.textContent = error.message;
  }
}
let armadaResultsRequest = 0;
async function loadArmadaResults(group = '', name = '') {
  const request = ++armadaResultsRequest;
  const details = Boolean(group);
  $('#armadaSummary').hidden = details;
  $('#armadaGroupDetails').hidden = !details;
  $('#backToArmadaSummary').hidden = !details;
  $('#armadaResultsTitle').textContent = details ? `Студенты группы ${name}` : armadaGroupReportTitle;
  const tbody = $(details ? '#armadaGroupDetails tbody' : '#armadaSummary tbody');
  const columns = details ? 9 : 11;
  const message = value => `<tr><td class="empty-state" colspan="${columns}">${escapeHtml(value)}</td></tr>`;
  tbody.innerHTML = message('Загружаем данные…');
  try {
    const data = await api('/api/armada-results' + (details ? `?group=${encodeURIComponent(group)}` : ''));
    if (request !== armadaResultsRequest) return;
    const cells = values=>values.map(value=>`<td class="armada-value">${escapeHtml(value || (value===0 ? '0' : '—'))}</td>`).join('');
    if (details) {
      const byStudent = new Map();
      for (const item of data.achievements) {
        if (!byStudent.has(item.student_id)) byStudent.set(item.student_id,[]);
        byStudent.get(item.student_id).push(item);
      }
      tbody.innerHTML = data.students.map(student=>{
        const {ranks,gto,teams,sections} = sportRecords(byStudent.get(student.id) || []);
        const distinctions = records => [...new Set(records.map(item=>item.distinction).filter(Boolean))].join(', ');
        const training = data.sport_attendance.filter(item=>item.student_id===student.id);
        return `<tr>${cells([student.name,student.health,distinctions(gto),distinctions(ranks),membershipLines(teams,'team_name'),membershipLines(sections,'sport_type'),trainingAttendance(training,'Сборная команда'),trainingAttendance(training,'Спортивная секция')])}<td><button class="detail-button" data-student="${Number(student.id)}" aria-label="Подробнее о студенте ${escapeHtml(student.name)}">Подробнее</button></td></tr>`;
      }).join('') || message('В группе нет студентов.');
    } else {
      const attendance = (group,discipline)=>{
        const item = data.sport_attendance.find(row=>row.group_code===group && row.discipline===discipline);
        return item ? `${item.present} из ${item.total}` : '—';
      };
      tbody.innerHTML = data.rows.map(row=>`<tr>${cells([row.group_name,row.total,row.gto,row.ranks,row.athletes,row.volunteers,row.teams,row.sections,attendance(row.group_code,'Сборная команда'),attendance(row.group_code,'Спортивная секция')])}<td><button class="detail-button" data-armada-group="${escapeHtml(row.group_code)}" data-group-name="${escapeHtml(row.group_name)}" aria-label="Подробнее о группе ${escapeHtml(row.group_name)}">Подробнее</button></td></tr>`).join('') || message('Группы пока не загружены.');
    }
  } catch (error) {
    if (request === armadaResultsRequest) tbody.innerHTML = message(error.message);
  }
}
function sportRecords(records) {
  const by = key => records.filter(item=>categoryKey(item.category)===key);
  return {ranks:by('rank'),gto:by('gto'),teams:by('team'),sections:by('section'),
    athletes:by('event').filter(item=>item.participant_role==='Участник'),
    volunteers:by('event').filter(item=>['Волонтер','Волонтёр'].includes(item.participant_role))};
}
function membershipLines(records, field) {
  return records.map(item=>{
    const term = item.semester ? `${item.semester} семестр · ` : '';
    const hours = item.semester_hours == null ? 'часы не указаны' : `${item.semester_hours} ч`;
    return `${item[field] || item.details || 'Название не указано'} · ${term}${hours}`;
  }).join('\n');
}
function renderStudentCard(data) {
  const s = data.student;
  const assessment = data.fitness_assessment || {};
  const grades = {2:'Неудовлетворительно',3:'Удовлетворительно',4:'Хорошо',5:'Отлично'};
  const {ranks,gto,teams,sections,athletes,volunteers} = sportRecords(data.achievements || []);
  const list = (items,key) => [...new Set(items.map(item=>item[key]).filter(Boolean))].join(', ');
  const marks = key => s[key] ? [s[key],s[key+'_date']&&displayDate(s[key+'_date'])].filter(Boolean).join(' · ') : '';
  const events = items => items.length ? [`Всего: ${items.length}`,...items.map(item=>
    [item.details,item.event_result,displayDate(item.record_date)].filter(Boolean).join(' · '))].join('\n') : '0';
  const sectionsData = [
    ['Исходные данные','Из утверждённых заявок студента',[
      ['ФИО',s.name],['Дата рождения',displayDate(s.birth_date)],['Учебная группа',s.display_code||s.group_code],
      ['Группа здоровья',s.health || s.approved_health],['Адрес электронной почты',s.email],['ВФСК «ГТО» до поступления',s.prior_gto],
      ['Спортивное звание (разряд) до поступления',s.prior_rank],
      ['Спортивное достижение до поступления',s.achievement_text],['Вид спорта до поступления',s.sport_before]
    ]],
    ['Учебная деятельность','Электив из заявки студента, результаты из журнала преподавателя',[
      ['Элективная дисциплина ФКиС',Object.entries(data.electives || {}).map(([term,choice])=>`${term} семестр — ${choice}`).join('\n')],
      ['Теория и методика ФКиС',grades[assessment.theory_grade] || marks('theory')],['Практика ФКиС',marks('practice')],
      ['Посещаемость ФКиС',data.attendance?.total ? `${data.attendance.present || 0} из ${data.attendance.total} отмеченных занятий` : 'Отметок пока нет'],
      ['Посещаемость в первом семестре',assessment.planned ? fitnessPercent(assessment) : '—'],
      ['Техника безопасности',assessment.safety_briefed ? 'Ознакомлен' : 'Не ознакомлен'],
      ['Итог по физической подготовленности',assessment.physical_status],
      ['Зачёт с оценкой',assessment.credit_status],
      ['Физическая подготовленность',(data.physical_tests || []).map(item=>
        [item.test_category,`${item.exercise}: ${item.result}`,item.grade,displayDate(item.record_date)].filter(Boolean).join(' · ')).join('\n')]
    ]],
    ['Внеучебная деятельность','Данные ССК «Армада» и журнала посещаемости',[
      ['Вид спорта',list(ranks,'sport_type')],['ВФСК «ГТО»',list(gto,'distinction')],
      ['Спортивное звание (разряд)',list(ranks,'distinction')],
      ['Участие в спортивных мероприятиях (спортсмен)',events(athletes)],
      ['Участие в спортивных мероприятиях (волонтёр)',events(volunteers)],
      ['Сборная команда',membershipLines(teams,'team_name')],['Спортивная секция',membershipLines(sections,'sport_type')],
      ['Посещаемость сборной',trainingAttendance(data.sport_attendance || [],'Сборная команда')],
      ['Посещаемость секции',trainingAttendance(data.sport_attendance || [],'Спортивная секция')]
    ]]
  ];
  return sectionsData.map(([title,source,fields])=>`<section class="student-card-section">
    <div class="panel-head"><div><h3>${title}</h3><p>${source}</p></div></div>
    <dl class="student-card-fields">${fields.map(([label,value])=>`<div><dt>${label}</dt><dd>${escapeHtml(value || '—')}</dd></div>`).join('')}</dl>
  </section>`).join('');
}
let studentCardRequest = 0;
async function studentCard(id) {
  const request = ++studentCardRequest;
  selectedStudentId = Number(id);
  $('#modalStudentName').textContent = 'Карточка студента';
  $('#studentDetails').textContent = 'Загружаем карточку…';
  $('#studentModal').hidden = false;
  try {
    const data = await api(`/api/student-card/${selectedStudentId}`);
    if (request !== studentCardRequest) return;
    $('#modalStudentName').textContent = data.student.name;
    $('#studentDetails').innerHTML = renderStudentCard(data);
  } catch (error) {
    if (request === studentCardRequest) $('#studentDetails').textContent = error.message;
  }
}
function fillCategoryFields(prefix, category) {
  const key = categoryKey(category);
  const formPrefix = prefix ? 'editAchievement' : 'achievement';
  filterAchievementChoices(key, $(`#${formPrefix}Distinction`), $(`#${formPrefix}Status`));
  document.querySelectorAll(prefix ? '.edit-achievement-field' : '.achievement-field').forEach(field => {
    field.hidden = !field.dataset.for.split(/\s+/).includes(key);
  });
  const eventStatus = $(`#${prefix ? 'editAchievementEventStatus' : 'achievementEventStatus'}`);
  if (eventStatus) eventStatus.required = key === 'event';
}
function formValue(prefix, suffix) { return $(`#${prefix}${suffix}`).value.trim(); }
function achievementPayload(prefix) {
  const category = formValue(prefix, 'Category');
  const key = categoryKey(category);
  const studentId = Number(formValue(prefix, 'Student'));
  const sportType = formValue(prefix, 'Sport');
  const distinction = formValue(prefix, 'Distinction');
  const ageGroup = formValue(prefix, 'AgeGroup');
  const teamName = formValue(prefix, 'Team');
  const section = formValue(prefix, 'Section');
  const role = formValue(prefix, 'Role');
  const eventName = formValue(prefix, 'Event');
  const eventResult = formValue(prefix, 'Result');
  const eventStatus = formValue(prefix, 'EventStatus');
  const dateValue = formValue(prefix, 'Date') || todayLocal();
  const membership = key === 'team' || key === 'section';
  const semester = membership ? formValue(prefix,'Semester') : '';
  const hours = membership ? formValue(prefix,'SemesterHours') : '';
  if (!studentId) throw new Error('Выберите студента из списка.');
  if (key === 'rank' && (!sportType || !distinction)) throw new Error('Укажите вид спорта и спортивное звание или разряд.');
  if (key === 'gto' && (!ageGroup || !distinction)) throw new Error('Укажите возрастную ступень и знак ГТО.');
  if (key === 'team' && !teamName) throw new Error('Укажите название сборной команды.');
  if (key === 'section' && !section) throw new Error('Укажите название спортивной секции.');
  if (membership && (prefix === 'achievement' || semester || hours) && (!semester || !hours)) throw new Error('Укажите семестр и количество часов.');
  if (key === 'event' && !eventName) throw new Error('Укажите наименование спортивного мероприятия.');
  if (key === 'event' && !eventStatus) throw new Error('Укажите статус спортивного мероприятия.');
  const file = $(`#${prefix}Document`).files[0];
  if (file && (file.type !== 'application/pdf' || file.size > 10*1024*1024)) throw new Error('Прикрепите PDF-файл размером до 10 МБ.');
  return (async () => {
    let documentBase64 = '';
    if (file) {
      const dataUrl = await new Promise((resolve,reject)=>{const reader=new FileReader();reader.onload=()=>resolve(reader.result);reader.onerror=()=>reject(new Error('Не удалось прочитать PDF-файл.'));reader.readAsDataURL(file);});
      documentBase64 = String(dataUrl).split(',')[1] || '';
    }
    return {
      student_id:studentId, category, details:key==='event'?eventName:'', record_date:dateValue,
      status:formValue(prefix,'Status'), sport_type:key==='rank'?sportType:key==='section'?section:'', distinction:key==='rank'||key==='gto'?distinction:'', age_group:key==='gto'?ageGroup:'',
      order_basis:formValue(prefix,'Order'), participant_role:key==='event'?role:'',
      event_result:key==='event'?eventResult:'', event_status:key==='event'?eventStatus:'', note:key==='event'?formValue(prefix,'Note'):'', team_name:key==='team'?teamName:'',
      semester, semester_hours:hours,
      document_name:file?.name || '', document_base64:documentBase64,
      remove_document:prefix==='editAchievement' && $('#removeAchievementDocument').checked
    };
  })();
}
function editAchievement(id) {
  const item = achievements.find(record => record.id === Number(id));
  if (!item) return;
  selectedAchievementId = item.id;
  $('#editAchievementStudent').innerHTML = students.map(student => `<option value="${student.id}">${escapeHtml(student.name)}</option>`).join('');
  $('#editAchievementStudent').value = item.student_id;
  $('#editAchievementCategory').value = item.category;
  if (!$('#editAchievementCategory').value) {
    const option = new Option(item.category, item.category);
    $('#editAchievementCategory').add(option);
    $('#editAchievementCategory').value = item.category;
  }
  $('#editAchievementSport').value = item.sport_type || '';
  $('#editAchievementDistinction').value = item.distinction || '';
  $('#editAchievementAgeGroup').value = item.age_group || '';
  $('#editAchievementTeam').value = item.team_name || '';
  $('#editAchievementSection').value = item.sport_type || '';
  $('#editAchievementSemester').value = item.semester ?? '';
  $('#editAchievementSemesterHours').value = item.semester_hours ?? '';
  $('#editAchievementRole').value = item.participant_role || 'Участник';
  $('#editAchievementEvent').value = item.details || '';
  $('#editAchievementResult').value = item.event_result || '';
  $('#editAchievementEventStatus').value = item.event_status || '';
  $('#editAchievementDate').value = isoDate(item.record_date) || todayLocal();
  $('#editAchievementOrder').value = item.order_basis || '';
  $('#editAchievementStatus').value = item.status || 'Подтверждено';
  $('#editAchievementNote').value = item.note || '';
  $('#editAchievementDocument').value = '';
  $('#removeAchievementDocument').checked = false;
  $('#editExistingDocument').hidden = !item.document_name;
  $('#editExistingDocument').innerHTML = item.document_name ? `Сейчас прикреплен: <a href="/api/achievement-document/${item.id}">${escapeHtml(item.document_name)}</a>` : '';
  fillCategoryFields('edit', item.category);
  $('#achievementEditModal').hidden = false;
}
async function readAchievementForm(prefix) { return await achievementPayload(prefix); }
function applyStudentSearch() { applyStudentFilter(); }
function updateTour() {
  const item = tour[step];
  go(item.view,item.mode,item.field);
  $('#tourTitle').textContent = item.title;
  $('#tourText').textContent = item.text;
  $('#tourCount').textContent = `${step+1} из ${tour.length}`;
  $('#tourNext').textContent = step === tour.length - 1 ? 'Готово' : 'Далее';
  $('#tourMask').hidden = false;
  requestAnimationFrame(()=>requestAnimationFrame(placeTourSpotlight));
}
function placeTourSpotlight() {
  const item = tour[step];
  const target = document.querySelector(`#${item.view} ${item.target}`);
  const spotlight = $('#tourSpotlight');
  if (!target || target.offsetParent === null) { spotlight.style.width='0'; spotlight.style.height='0'; return; }
  const rect = target.getBoundingClientRect(), pad=8;
  spotlight.style.left=`${Math.max(6,rect.left-pad)}px`;
  spotlight.style.top=`${Math.max(6,rect.top-pad)}px`;
  spotlight.style.width=`${Math.min(innerWidth-12,rect.width+pad*2)}px`;
  spotlight.style.height=`${Math.min(innerHeight-12,rect.height+pad*2)}px`;
}
function closeGuide() { $('#tourMask').hidden=true; $('#tourSpotlight').removeAttribute('style'); }
let tour = [];
const tourByRole = {
  "Преподаватель кафедры ФВ":[
    {view:'teacherResults',target:'#teacherResultsTable',title:'Сводные данные',text:'Откройте факультет из списка. В сводке можно выбрать курс и перейти к учебным группам и карточкам студентов.'},
    {view:'attendance',target:'#attendanceSetup',title:'Журнал посещаемости',text:'Выберите дисциплину и занятие или спортивную деятельность и вид спорта, затем отметьте студентов.'},
    {view:'physical',target:'#fitnessResults',title:'Физическая подготовленность',text:'Нажмите на ячейку упражнения в строке студента, чтобы записать результат.'}
  ],
  "Сотрудник ССК «Армада»":[{view:'roleHome',target:'#roleHomeActions',title:'Ввод спортивных данных',text:'Раскройте «Ввод данных» и выберите нужную категорию. Форма откроется сразу.'},{view:'armadaResults',target:'#armadaSummary',title:'Результаты по группам',text:'Нажмите «Подробнее» в строке группы, чтобы увидеть студентов и открыть их карточки.'}],
  "Ответственный исполнитель кафедры ФВ":[{view:'approvals',target:'#approvalList',title:'Проверка заявок',text:'Подтвердите данные студента или верните их на исправление с причиной. Студент увидит решение в личном кабинете; письмо отправится при настроенном SMTP.'},{view:'health',target:'#healthBody',title:'Группа здоровья',text:'Выберите категорию здоровья для студента и сохраните изменение.'},{view:'reports',target:'#consolidatedBody',title:'Сводные данные',text:'Отчет сгруппирован по курсам и содержит только числовые показатели, без ФИО.'}],
  "Студент":[{view:'studentPortal',mode:'0',target:'#studentSubmissionPanel',title:'Группа здоровья и электив',text:'После подтверждения регистрации заполните оба раздела и отправьте их одной заявкой.'},{view:'studentPortal',mode:'1',target:'#mySubmissionList',title:'Результаты и решения',text:'В карточке отображаются подтвержденные данные и причины возврата заявок на исправление.'}]
};
const defaultTour = [
  {view:'dashboard',target:'.metric-grid',title:'Карточка группы',text:'Сводные показатели пересчитываются по выбранной группе и сохраненным данным.'},
  {view:'students',target:'#studentsBody',title:'Список студентов',text:'Состав загружен из списка ИСУ. Откройте карточку, чтобы просмотреть и изменить данные студента.'},
  {view:'attendance',target:'#attendanceSetup',title:'Посещаемость',text:'Сначала выберите дисциплину и подтвердите выбор. Затем установите дату, отметьте каждого студента и сохраните журнал.'},
  {view:'physical',target:'#fitnessResults',title:'Физическая подготовленность',text:'Выберите упражнение в строке студента. Повторная запись того же упражнения за эту дату обновится.'},
  {view:'achievements',target:'.achievement-tabs',title:'Спортивные достижения',text:'Ведите спортивные разряды, ГТО, членство в сборной или секции и участие в мероприятиях. К записи можно приложить подтверждающий PDF.'},
  {view:'groupCard',target:'#groupRosterBody',title:'Карточка группы',text:'Ведомость показывает состав группы и подтвержденные показатели учета.'},
  {view:'reports',target:'#consolidatedBody',title:'Сводные данные',text:'Отчет сгруппирован по курсам и содержит только числовые показатели, без ФИО студентов.'}
];
let step = 0;

document.addEventListener('click', async event => {
  const goButton = event.target.closest('[data-go]');
  const studentButton = event.target.closest('[data-student]');
  const achievementButton = event.target.closest('[data-achievement]');
  const filter = event.target.closest('[data-student-filter]');
  const closeButton = event.target.closest('[data-close]');
  const attendanceButton = event.target.closest('[data-set]');
  const roleChoice = event.target.closest('[data-role]');
  const reviewButton = event.target.closest('[data-review]');
  const healthSave = event.target.closest('[data-save-health]');
  const healthGroup = event.target.closest('[data-health-group]');
  const armadaGroup = event.target.closest('[data-armada-group]');
  const teacherGroup = event.target.closest('[data-teacher-group]');
  const facultyButton = event.target.closest('[data-teacher-faculty]');
  if (facultyButton) {
    teacherFaculty = facultyButton.dataset.teacherFaculty;
    teacherReportGroups = false;
    $('#teacherCourse').value = '';
    loadTeacherResults();
  }
  if (event.target.closest('[data-teacher-groups]')) renderTeacherReport(true);
  if (teacherGroup) {
    go('groupCard');
    $('#groupRosterBody').innerHTML = '<tr><td colspan="15" class="empty-state">Загружаем группу…</td></tr>';
    window.setActiveGroup(teacherGroup.dataset.teacherGroup);
  }
  if (healthGroup) openHealthDetails(healthGroup);
  if (armadaGroup) loadArmadaResults(armadaGroup.dataset.armadaGroup,armadaGroup.dataset.groupName);
  if (goButton) {
    go(goButton.dataset.go, goButton.dataset.mode, goButton.dataset.field);
    if (goButton.dataset.go === 'achievements') {
      const kind = goButton.dataset.kind;
      $('#achievements').classList.toggle('achievement-entry',Boolean(kind));
      if (kind) openAchievementForm(kind);
      else $('#achievementModal').hidden = true;
    }
  }
  if (studentButton) studentCard(studentButton.dataset.student);
  if(healthSave){const studentId=Number(healthSave.dataset.saveHealth),health=$(`[data-health-student="${studentId}"]`).value;if(!health)return toast('Выберите группу здоровья.');try{await api('/api/student-health','PUT',{student_id:studentId,health});await load();toast('Группа здоровья сохранена.')}catch(error){toast(error.message)}}
  if (achievementButton) editAchievement(achievementButton.dataset.achievement);
  if (filter) {
    studentFilter=filter.dataset.studentFilter;
    document.querySelectorAll('[data-student-filter]').forEach(button=>button.classList.toggle('active',button===filter));
    applyStudentFilter();
  }
  if (closeButton) {
    $(`#${closeButton.dataset.close}`).hidden=true;
    if (closeButton.dataset.close==='achievementModal' && $('#achievements').classList.contains('achievement-entry')) go('roleHome');
  }
  if (attendanceButton) {
    const toggle=attendanceButton.parentElement;
    const student=attendanceRoster.find(item=>item.id===Number(toggle.dataset.id));
    if (attendanceReady && student && !$('#saveAttendance').hasAttribute('aria-busy')) {
      student.present=attendanceButton.dataset.set==='true';
      for (const button of toggle.children) {
        button.classList.toggle('on',student.present && button.dataset.set==='true');
        button.classList.toggle('off',!student.present && button.dataset.set==='false');
        button.setAttribute('aria-pressed',String(student.present===(button.dataset.set==='true')));
      }
    }
  }
  if (roleChoice) {
    try { await api('/api/demo-role','POST',{role:roleChoice.dataset.role}); location.reload(); }
    catch(error){toast(error.message);}
  }
  if (reviewButton) {
    const status=reviewButton.dataset.status,note=$(`#review-note-${reviewButton.dataset.review}`).value.trim();
    try { const result=await api(`/api/review-submission/${reviewButton.dataset.review}`,'POST',{status,note}); await loadApprovals(); toast(result.email_sent?'Решение сохранено, уведомление отправлено по почте.':'Решение сохранено; студент увидит его в личном кабинете.'); }
    catch(error){toast(error.message);}
  }
  if (!event.target.closest('.role-picker') && $('#roleMenu')) { $('#roleMenu').hidden=true; $('#roleButton').setAttribute('aria-expanded','false'); }
});
$('#studentSearch').addEventListener('input',applyStudentSearch);
$('#roleButton').onclick=()=>{const menu=$('#roleMenu');menu.hidden=!menu.hidden;$('#roleButton').setAttribute('aria-expanded',String(!menu.hidden));};
$('#disciplineSelect').addEventListener('change',()=>$('#confirmDiscipline').disabled=!$('#disciplineSelect').value);
function renderAttendance(message = '') {
  const sports = sportsAttendance.includes(activeDiscipline);
  $('#attendanceGroupHeading').hidden = !sports;
  $('#attendanceStudentCount').textContent = attendanceRoster.length;
  $('#attendanceBody').innerHTML = attendanceRoster.map((student,index) => `<tr>
    <td>${index+1}</td><td><b>${escapeHtml(student.name)}</b></td>
    ${sports?`<td>${escapeHtml(student.group_name)}</td>`:''}
    <td><div class="attendance-toggle" data-id="${student.id}">
      <button class="${student.present?'on':''}" data-set="true" aria-pressed="${student.present}" ${attendanceReady?'':'disabled'}>Присутствовал</button>
      <button class="${student.present?'':'off'}" data-set="false" aria-pressed="${!student.present}" ${attendanceReady?'':'disabled'}>Отсутствовал</button>
    </div></td><td><button class="detail-button" data-student="${student.id}" aria-label="Подробнее: ${escapeHtml(student.name)}">Подробнее</button></td></tr>`
  ).join('') || `<tr><td colspan="${sports?5:4}" class="empty-state">${escapeHtml(message || 'В списке пока нет студентов.')}</td></tr>`;
}
function updateAttendanceSave() {
  const button = $('#saveAttendance');
  button.disabled = !attendanceReady || !attendanceRoster.length || button.hasAttribute('aria-busy');
}
async function loadAttendance() {
  const request = ++attendanceRequest;
  const sports = sportsAttendance.includes(activeDiscipline);
  const electives = activeDiscipline === 'Элективная физическая культура и спорт';
  const date = $('#lessonDate').value;
  const dateQuery = date || todayLocal();
  const topic = $('#lessonTopic');
  attendanceReady = false;
  attendanceRoster = [];
  updateAttendanceSave();
  renderAttendance('Загружаем список…');
  try {
    if (sports) {
      const query = new URLSearchParams({discipline:activeDiscipline,sport:activeLessonType,date:dateQuery});
      const data = await api(`/api/sports-attendance?${query}`);
      if (request !== attendanceRequest) return;
      topic.replaceChildren(new Option('Выберите вид спорта',''), ...data.sports.map(name=>new Option(name,name)));
      topic.value = data.sports.includes(activeLessonType) ? activeLessonType : '';
      activeLessonType = topic.value;
      attendanceRoster = data.students;
      attendanceReady = Boolean(activeLessonType && date);
      renderAttendance(data.sports.length ? 'Выберите вид спорта.' : 'Утверждённых записей о составе пока нет.');
    } else {
      const query = new URLSearchParams({group:activeGroup,date:dateQuery,discipline:activeDiscipline,lesson_type:activeLessonType});
      const [data,options] = await Promise.all([
        api(`/api/bootstrap?${query}`),
        topic.options.length <= 1 ? api('/api/attendance-options') : null
      ]);
      if (request !== attendanceRequest) return;
      if (options) {
        const types = electives ? options.elective_activities : options.lesson_types;
        topic.replaceChildren(new Option(electives?'Выберите тему':'Выберите занятие',''), ...types.map(name=>new Option(name,name)));
      }
      const marked = new Map(data.attendance_records.map(row => [Number(row.student_id),row]));
      attendanceRoster = data.students.map(student=>({...student,present:Number(marked.get(Number(student.id))?.present)===1}));
      attendanceReady = Boolean(activeLessonType && date);
      renderAttendance();
    }
  } catch (error) {
    if (request === attendanceRequest) renderAttendance(error.message);
  } finally {
    if (request === attendanceRequest) updateAttendanceSave();
  }
}
$('#confirmDiscipline').onclick=()=>{
  activeDiscipline = $('#disciplineSelect').value;
  if (!activeDiscipline) return;
  const sports = sportsAttendance.includes(activeDiscipline);
  const electives = activeDiscipline === 'Элективная физическая культура и спорт';
  $('#groupPickerRow').hidden = sports;
  $('#lessonActivityLabel').textContent = sports ? 'Вид спорта' : electives ? 'Практическое занятие' : 'Занятие';
  $('#lessonTopic').replaceChildren(new Option(sports?'Выберите вид спорта':electives?'Выберите тему':'Выберите занятие',''));
  $('#activeDisciplineLabel').textContent = activeDiscipline;
  $('#attendanceSubtitle').innerHTML = sports ? 'Состав по всем учебным группам' :
    `Группа <span data-group-label>${escapeHtml(window.groupDisplayName?.(activeGroup) || activeGroup)}</span>`;
  $('#attendanceSetup').hidden = true;
  $('#attendanceJournal').hidden = false;
  $('#saveAttendance').hidden = false;
  loadAttendance();
};
$('#changeDiscipline').onclick=resetAttendanceFlow;
$('#lessonTopic').onchange=()=>{
  activeLessonType = $('#lessonTopic').value;
  loadAttendance();
};
$('#lessonDate').onchange=()=>{ if (activeDiscipline) loadAttendance(); };
$('#saveAttendance').onclick=async()=>{
  const button = $('#saveAttendance');
  if (!attendanceReady) return;
  try {
    await runFormAction(button, async()=>{
      await api('/api/attendance','POST',{lesson_date:$('#lessonDate').value,discipline:activeDiscipline,
        lesson_type:activeLessonType,items:attendanceRoster.map(({id,present})=>({id,present}))});
      toast('Отметки сохранены.');
      load().catch(error=>toast(error.message));
    });
  } catch (error) {
    toast(error.message);
  } finally {
    updateAttendanceSave();
  }
};
$('#lessonDate').value=todayLocal();
$('#healthElectiveForm').onsubmit = event => {
  event.preventDefault();
  const button = $('#submitStudentData');
  runFormAction(button, async () => {
    const file = $('#submissionHealthDocument').files[0];
    const data = {
      health: $('#submissionHealth').value,
      elective: $('#submissionElective').value.trim(),
      elective_semester: $('#submissionSemester').value
    };
    if (file) {
      if (file.type !== 'application/pdf' || file.size > 3*1024*1024) throw new Error('Приложите PDF до 3 МБ.');
      const dataUrl = await new Promise((resolve,reject)=>{
        const reader = new FileReader();
        reader.onload = () => resolve(reader.result);
        reader.onerror = () => reject(new Error('Не удалось прочитать PDF.'));
        reader.readAsDataURL(file);
      });
      data.health_document_name = file.name;
      data.health_document_base64 = String(dataUrl).split(',')[1];
    }
    await api('/api/student-submissions','POST',data);
    $('#healthElectiveForm').hidden = true;
    $('#submissionHealthDocument').value = '';
    $('#studentPortalStatus').textContent = 'Этап 2. Группа здоровья и электив отправлены на проверку.';
    await loadStudentPortal();
    toast('Заявка отправлена ответственному исполнителю.');
  }).catch(error=>toast(error.message));
};
function populateAchievementStudents(reset = false) {
  const select = $('#achievementStudent');
  const previous = reset ? '' : select.value;
  select.replaceChildren(new Option(students.length ? 'Выберите студента' : 'В группе нет студентов',''), ...students.map(student=>{
    const option = new Option(student.name,student.id);
    option.dataset.birth = student.birth_date || '';
    return option;
  }));
  select.value = [...select.options].some(option=>option.value===previous) ? previous : '';
  select.dispatchEvent(new Event('change'));
}
function openAchievementForm(kind) {
  ['achievementSport','achievementDistinction','achievementAgeGroup','achievementTeam','achievementSection','achievementEvent','achievementResult','achievementEventStatus','achievementOrder','achievementNote','achievementSemester','achievementSemesterHours'].forEach(id=>$('#'+id).value='');
  $('#achievementStatus').value='Действующий';
  $('#achievementRole').value='Участник';
  $('#achievementDate').value=todayLocal();
  populateAchievementStudents(true);
  $('#achievementDocument').value='';
  const category = [...$('#achievementCategory').options].find(option=>categoryKey(option.value)===kind)?.value;
  $('#achievementCategory').value=category || 'Спортивное звание (разряд)';
  const entry = $('#achievements').classList.contains('achievement-entry');
  $('#achievementCategory').closest('label').hidden = entry;
  $('#achievementModal h2').textContent = entry ? $('#achievementCategory').value : 'Спортивное достижение';
  const selected=$('#achievementStudent').selectedOptions[0];$('#achievementAgeGroup').value=gtoStageFromBirth(selected?.dataset.birth,$('#achievementDate').value)||'';
  fillCategoryFields('', $('#achievementCategory').value);
  $('#achievementModal').hidden=false;
}
$('#openAchievement').onclick=()=>openAchievementForm($('.achievement-tabs .active')?.dataset.achievementFilter);
$('#achievementCategory').onchange=event=>{fillCategoryFields('',event.target.value);if(categoryKey(event.target.value)==='gto'){const selected=$('#achievementStudent').selectedOptions[0];$('#achievementAgeGroup').value=gtoStageFromBirth(selected?.dataset.birth,$('#achievementDate').value)||'';}};
$('#editAchievementCategory').onchange=event=>fillCategoryFields('edit',event.target.value);
$('#saveAchievement').onclick=async()=>{
  try {
    await api('/api/achievements','POST',await readAchievementForm('achievement'));
    if ($('#achievements').classList.contains('achievement-entry') && $('#achievements').classList.contains('active-view')) {
      openAchievementForm(categoryKey($('#achievementCategory').value));
    } else $('#achievementModal').hidden=true;
    await load(); toast('Запись добавлена.');
  }
  catch(error) { toast(error.message); }
};
$('#editStudent').onclick=()=>{
  const student=students.find(item=>item.id===selectedStudentId);
  if(!student)return;
  $('#editStudentName').value=student.name;
  $('#editStudentBirth').value=isoDate(student.birth_date);
  $('#editStudentHealth').value=student.health || 'не указана';
  $('#editStudentAttendance').value=student.attendance;
  $('#editStudentAttendance').disabled=Number(student.attendance_records_count)>0;
  $('#editStudentAttendance').title=Number(student.attendance_records_count)>0?'Посещаемость рассчитывается по сохраненным занятиям.':'Нет отметок посещаемости; можно задать исходное значение.';
  $('#editStudentTheory').value=student.theory || 'не указано';
  $('#editStudentTheoryDate').value=isoDate(student.theory_date);
  $('#editStudentPractice').value=student.practice || 'не указано';
  $('#studentModal').hidden=true;
  $('#studentEditModal').hidden=false;
};
$('#saveStudentEdit').onclick=async()=>{
  const name=$('#editStudentName').value.trim(),attendance=Number($('#editStudentAttendance').value);
  if(name.split(/\s+/).length<2||!Number.isFinite(attendance)||attendance<0||attendance>100)return toast('Проверьте ФИО и посещаемость от 0 до 100.');
  try { await api(`/api/students/${selectedStudentId}`,'PUT',{name,health:$('#editStudentHealth').value,attendance,theory:$('#editStudentTheory').value,practice:$('#editStudentPractice').value,birth_date:$('#editStudentBirth').value,theory_date:$('#editStudentTheoryDate').value}); $('#studentEditModal').hidden=true; await load(); toast('Карточка студента сохранена.'); }
  catch(error) { toast(error.message); }
};
$('#saveAchievementEdit').onclick=async()=>{
  try { await api(`/api/achievements/${selectedAchievementId}`,'PUT',await readAchievementForm('editAchievement')); $('#achievementEditModal').hidden=true; await load(); toast('Изменения достижения сохранены.'); }
  catch(error) { toast(error.message); }
};
$('#addStudent').onclick=()=>$('#addStudentModal').hidden=false;
$('#saveStudent').onclick=async()=>{
  const name=$('#newStudentName').value.trim();
  if(name.split(/\s+/).length<2)return toast('Укажите фамилию и имя студента.');
  try { await api('/api/students','POST',{name,health:$('#newStudentHealth').value,group_code:activeGroup}); $('#addStudentModal').hidden=true; $('#newStudentName').value=''; await load(); toast('Студент добавлен.'); }
  catch(error) { toast(error.message); }
};
$('#exportReport').onclick=()=>{window.location.href='/api/consolidated.xlsx';toast('Сводная ведомость подготовлена.')};
$('#exportGroupRoster').onclick=()=>{window.location.href=`/api/export.xlsx?group=${encodeURIComponent(activeGroup)}`;toast('Ведомость группы подготовлена.')};
$('#saveGroupOrganizer').onclick=async()=>{try{await api('/api/group-organizer','PUT',{group_code:activeGroup,sports_organizer:$('#groupOrganizerName').value.trim()});toast('Спортивный организатор группы сохранен.')}catch(error){toast(error.message)}};
  $('#guideStart').onclick=()=>{tour=tourByRole[selectedRole]||defaultTour;step=0;updateTour();};
$('#tourNext').onclick=()=>{step===tour.length-1?closeGuide():(step++,updateTour());};
$('#tourSkip').onclick=$('#closeTour').onclick=closeGuide;
addEventListener('resize',()=>!$('#tourMask').hidden&&placeTourSpotlight());
for (const id of ['saveAchievement','saveAchievementEdit','saveStudent','saveStudentEdit','saveGroupOrganizer']) {
  const button = $('#'+id), action = button.onclick;
  button.onclick = event => runFormAction(button, () => action(event)).catch(error => toast(error.message));
}
$('.brand').onclick = event => { event.preventDefault(); go('roleHome'); };
$('#teacherCourse').onchange = () => loadTeacherResults();
$('#teacherFacultyListBack').onclick = () => { teacherFaculty = ''; loadTeacherResults(); };
$('#teacherFacultyBack').onclick = () => renderTeacherReport(false);
$('#backToArmadaSummary').onclick = () => loadArmadaResults();
$('#backToHealthSummary').onclick = () => {
  $('#groupHealthDetails').hidden = true;
  $('#groupHealthSummary').hidden = false;
  $('#groupHealthSummary [data-health-group]')?.focus();
};
$('#retryWorkspace').onclick = () => location.reload();
initializeApp().catch(error=>{
  $('#workspaceLoading').textContent = error.message || 'Не удалось загрузить рабочее место.';
  $('#workspaceRecovery').hidden = false;
});
