let fitnessData;
let fitnessRequest = 0;
let fitnessSelection;

const fitnessGrade = grade => grade == null ? '—' : `${grade} · ${fitnessData.grades[grade]}`;
const fitnessPercent = row => row.planned
  ? `${row.present} из ${row.planned}${row.percent == null ? '' : ` · ${row.percent.toLocaleString('ru-RU')}%`}`
  : 'Укажите число занятий';

function trainingAttendance(records, discipline) {
  return records.filter(row=>row.discipline===discipline).map(row=>
    `${row.lesson_type} · ${row.present} из ${row.total} занятий`).join('\n') || '—';
}

function renderFitnessMatrix() {
  const {qualities, exercises, students: roster} = fitnessData;
  const byQuality = qualities.map((_,index)=>exercises.filter(item=>item.quality===index));
  const qualityHeaders = byQuality.map((items,index)=>
    `<th scope="colgroup" colspan="${items.length*2+1}">${escapeHtml(qualities[index])}</th>`).join('');
  const testHeaders = byQuality.map(items=>items.map(exercise=>
    `<th scope="colgroup" colspan="2">${escapeHtml(exercise.name)}<small>${exercise.unit}</small></th>`).join('')+
    '<th scope="col" rowspan="2">Лучшая оценка</th>').join('');
  const subHeaders = exercises.map(()=>'<th scope="col">Результат</th><th scope="col">Оценка</th>').join('');
  const body = roster.map((student,index)=>{
    const groups = byQuality.map((items,quality)=>items.map(exercise=>{
      const attempt = student.best_tests[exercise.id];
      const label = `Результат: ${student.name}, ${exercise.name}`;
      return `<td><button class="detail-button" data-fitness-student="${student.id}" data-exercise="${exercise.id}"
        aria-label="${escapeHtml(label)}" title="${escapeHtml(attempt ? displayDate(attempt.date) : 'Внести результат')}">${escapeHtml(attempt?.result || '+ Внести')}</button></td>
        <td>${attempt?.grade ?? '—'}</td>`;
    }).join('')+`<td class="quality-best"><b>${student.best_qualities[quality] ?? '—'}</b></td>`).join('');
    return `<tr><td>${index+1}</td><th scope="row" class="fitness-name">${escapeHtml(student.name)}</th>${groups}
      <td>${escapeHtml(student.physical_grade == null ? student.physical_status : fitnessGrade(student.physical_grade))}</td>
      <td><button class="detail-button" data-student="${student.id}">Подробнее</button></td></tr>`;
  }).join('');
  $('#fitnessResults').innerHTML = `<thead>
    <tr><th rowspan="3" scope="col">№</th><th rowspan="3" scope="col" class="fitness-name">ФИО</th>${qualityHeaders}
    <th rowspan="3" scope="col">Итоговая оценка</th><th rowspan="3" scope="col">Карточка студента</th></tr>
    <tr>${testHeaders}</tr><tr>${subHeaders}</tr></thead><tbody>${body}</tbody>`;
}

function renderAttestation() {
  const {students: roster, period} = fitnessData;
  $('#fitnessStart').value = isoDate(period?.starts_on) || '';
  $('#fitnessEnd').value = isoDate(period?.ends_on) || '';
  $('#fitnessTotal').value = period?.lesson_total || '';
  $('#assessmentBody').innerHTML = roster.map((row,index)=>`<tr>
    <td>${index+1}</td><th scope="row" class="fitness-name">${escapeHtml(row.name)}</th>
    <td>${escapeHtml(row.health || 'Не указана')}</td>
    <td>${row.safety_briefed ? 'Ознакомлен' : 'Не ознакомлен'}</td>
    <td>${escapeHtml(fitnessPercent(row))}</td><td>${fitnessGrade(row.theory_grade)}</td>
    <td>${escapeHtml(row.physical_grade == null ? row.physical_status : fitnessGrade(row.physical_grade))}</td>
    <td>${escapeHtml(row.credit_grade == null ? row.credit_status : fitnessGrade(row.credit_grade))}</td>
    <td><button class="detail-button" data-assessment-student="${row.id}">Внести данные</button>
    <button class="detail-button" data-student="${row.id}">Карточка</button></td></tr>`).join('');
}

async function loadFitness() {
  const request = ++fitnessRequest;
  const group = activeGroup;
  const status = ['#fitnessStatus','#assessmentStatus'].map(id=>$(id));
  status.forEach(node=>node.textContent='Загружаем группу…');
  $('#fitnessResults').replaceChildren();
  $('#assessmentBody').replaceChildren();
  $('#saveFitnessPeriod').disabled = true;
  fitnessData = undefined;
  try {
    const data = await api(`/api/fitness-assessment?group=${encodeURIComponent(group)}`);
    if (request !== fitnessRequest || group !== activeGroup) return;
    fitnessData = {...data,group};
    $('#saveFitnessPeriod').disabled = false;
    renderFitnessMatrix();
    renderAttestation();
    if ($('#groupCard').classList.contains('active-view')) renderGroupRoster();
    const message = data.students.length ? '' : 'Список группы пуст.';
    status.forEach(node=>node.textContent=message);
  } catch (error) {
    if (request !== fitnessRequest) return;
    status.forEach(node=>node.textContent=error.message);
    if ($('#groupCard').classList.contains('active-view')) toast(error.message);
  }
}

function openFitnessResult(studentId, code) {
  const student = fitnessData.students.find(row=>row.id===studentId);
  const exercise = fitnessData.exercises.find(item=>item.id===code);
  const previous = student.best_tests[code];
  fitnessSelection = {group:fitnessData.group, studentId, code};
  $('#fitnessResultContext').textContent = `${student.name} · ${exercise.name} (${exercise.unit})`;
  const dateInput = $('#physicalDate');
  dateInput.min = isoDate(fitnessData.period?.starts_on);
  dateInput.max = isoDate(fitnessData.period?.ends_on);
  const today = todayLocal();
  const defaultDate = dateInput.min && today < dateInput.min ? dateInput.min :
    dateInput.max && today > dateInput.max ? dateInput.max : today;
  dateInput.value = isoDate(previous?.date) || defaultDate;
  $('#physicalResult').placeholder = exercise.unit === 'мин:с' ? 'Например, 4:20' : exercise.unit;
  $('#physicalResult').value = previous?.result || '';
  $('#fitnessResultDialog').showModal();
}

function openLegacyFitnessResult(id) {
  const record = physicalTests.find(item=>item.id===id);
  if (!record) return;
  fitnessSelection = {studentId:record.student_id, exercise:record.exercise, category:record.test_category};
  $('#fitnessResultContext').textContent = `${record.name} · ${record.exercise}`;
  const dateInput = $('#physicalDate');
  dateInput.min = dateInput.max = '';
  dateInput.value = isoDate(record.record_date) || todayLocal();
  $('#physicalResult').placeholder = 'Значение и единица измерения';
  $('#physicalResult').value = record.result;
  $('#fitnessResultDialog').showModal();
}

function populateAllowedTests(student, selected) {
  const fieldset = $('#assessmentAllowed');
  const available = student.profile_options[$('#assessmentProfile').value] || [];
  fieldset.hidden = !['ПМГ','СМГ'].includes(student.health) || !available.length;
  fieldset.querySelector('div').innerHTML = fieldset.hidden ? '' : fitnessData.exercises
    .filter(exercise=>available.includes(exercise.id))
    .map(exercise=>`<label class="inline-check"><input type="checkbox" name="allowed" value="${exercise.id}"
      ${selected.includes(exercise.id)?'checked':''}> ${escapeHtml(exercise.name)}</label>`).join('');
}

function openAssessment(studentId) {
  const student = fitnessData.students.find(row=>row.id===studentId);
  fitnessSelection = {group:fitnessData.group,studentId};
  $('#assessmentName').textContent = student.name;
  for (const id of ['#assessmentTheory','#assessmentGtoGrade']) {
    $(id).replaceChildren(new Option('Не выставлена',''),...Object.entries(fitnessData.grades)
      .map(([value,label])=>new Option(`${value} · ${label}`,value)));
  }
  $('#assessmentTheory').value = student.theory_grade ?? '';
  $('#assessmentProfile').value = student.norm_profile || '';
  $('#assessmentSafety').checked = Boolean(student.safety_briefed);
  $('#assessmentClearance').checked = Boolean(student.medical_clearance);
  $('#assessmentGto').checked = Boolean(student.gto_exempt);
  $('#assessmentGtoGrade').value = student.gto_credit_grade ?? '';
  $('#assessmentGtoGradeField').hidden = !student.gto_exempt;
  populateAllowedTests(student,student.allowed_tests || []);
  $('#assessmentDialog').showModal();
}

document.addEventListener('click',event=>{
  const test = event.target.closest('[data-fitness-student]');
  const legacy = event.target.closest('[data-legacy-test]');
  const assessment = event.target.closest('[data-assessment-student]');
  if (test) openFitnessResult(Number(test.dataset.fitnessStudent),test.dataset.exercise);
  if (legacy) openLegacyFitnessResult(Number(legacy.dataset.legacyTest));
  if (assessment) openAssessment(Number(assessment.dataset.assessmentStudent));
  event.target.closest('[data-dismiss-dialog]')?.closest('dialog').close();
});

function bindFitnessForm(form, button, action) {
  $(form).onsubmit = event=>{
    event.preventDefault();
    runFormAction($(button), async()=>{
      await action();
      toast('Данные сохранены.');
    }).then(()=>{
      if (form === '#fitnessResultForm') load().catch(error=>toast(error.message));
      loadFitness();
    }).catch(error=>toast(error.message));
  };
}
document.addEventListener('DOMContentLoaded',()=>{
  $('#assessmentGto').onchange = event=>{
    $('#assessmentGtoGradeField').hidden = !event.target.checked;
  };
  $('#assessmentProfile').onchange = ()=>{
    const student = fitnessData.students.find(row=>row.id===fitnessSelection.studentId);
    const checked = [...$('#assessmentAllowed').querySelectorAll('input:checked')].map(input=>input.value);
    populateAllowedTests(student,checked);
  };
  bindFitnessForm('#fitnessResultForm','#savePhysical',async()=>{
    const {studentId,code,exercise,category} = fitnessSelection;
    await api('/api/physical-tests','POST',{student_id:studentId,exercise_id:code,exercise,test_category:category,
      record_date:$('#physicalDate').value,result:$('#physicalResult').value});
    $('#fitnessResultDialog').close();
  });
  bindFitnessForm('#fitnessPeriodForm','#saveFitnessPeriod',()=>api('/api/fitness-period','POST',{
    group:activeGroup,starts_on:$('#fitnessStart').value,ends_on:$('#fitnessEnd').value,lesson_total:$('#fitnessTotal').value
  }));
  bindFitnessForm('#assessmentForm','#saveAssessment',async()=>{
    const theory = $('#assessmentTheory').value;
    const gto = $('#assessmentGto').checked;
    const gtoGrade = $('#assessmentGtoGrade').value;
    await api('/api/fitness-assessment','POST',{group:fitnessSelection.group,student_id:fitnessSelection.studentId,
      theory_grade:theory ? Number(theory) : null,norm_profile:$('#assessmentProfile').value,
      safety_briefed:$('#assessmentSafety').checked,medical_clearance:$('#assessmentClearance').checked,
      gto_exempt:gto,gto_credit_grade:gto && gtoGrade ? Number(gtoGrade) : null,
      allowed_tests:[...new FormData($('#assessmentForm')).getAll('allowed')]});
    $('#assessmentDialog').close();
  });
});
