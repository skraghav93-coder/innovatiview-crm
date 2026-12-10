-- 042  Process Excellence: one table per sheet (10 Dec 2026)
-- Every Process Excellence sheet now has its own table with one column per sheet column, so each can be exported as it is
-- (Supabase Table Editor > Export to CSV, or any reporting tool). A row holds the whole sheet row: the values from the CRM
-- (center, RM, AM, vendor, counts), the values typed by the audit team, and the calculated %, marks and ranks
-- (% stored as 0-100). The CRM writes them while an editor works on the tab and on "Save to tables".
--   Rows are kept by IDs and real dates: center code + exam date, employee ID of RM / AM / VM, vendor code.
--   Column list per sheet and service: table pe_columns (which column is typed, from the CRM or calculated).
--   Edit history: every change of a typed value is written to change_log (who, when, old -> new); right-click a cell in the
--   tab to see it (function pe_cell_history). Calculated values are not logged.
--   pe_data (sql_041) is no longer used: the tab moves its values into these tables the first time an editor opens a project.
-- Same access as 041. Needs 041 (pe_can_edit) and the change_log / who() of the base scripts. Safe to run more than once.

create table if not exists public.pe_columns (tbl text not null, sheet text not null, service text not null, k text not null, col text not null,
  label text not null, kind text not null, is_pct boolean not null default false, typ text not null default 'text', primary key (tbl, service, kind, k));
alter table public.pe_columns add column if not exists typ text not null default 'text';
alter table public.pe_columns enable row level security;
drop policy if exists pe_columns_read on public.pe_columns;
create policy pe_columns_read on public.pe_columns for select to authenticated using (true);
grant select on public.pe_columns to authenticated;
delete from public.pe_columns;
insert into public.pe_columns(tbl, sheet, service, k, col, label, kind, is_pct, typ) values
  ('pe_ach_audit','ACH Audit','Biometric','pc','project_code_shown','Project Code','fix',false,'text'),
  ('pe_ach_audit','ACH Audit','Biometric','state','state','State','fix',false,'text'),
  ('pe_ach_audit','ACH Audit','Biometric','city','city','City','fix',false,'text'),
  ('pe_ach_audit','ACH Audit','Biometric','vendor','vendor_name','Vendor Name','fix',false,'text'),
  ('pe_ach_audit','ACH Audit','Biometric','vm','vm_name','VM Name','fix',false,'text'),
  ('pe_ach_audit','ACH Audit','Biometric','ch','city_head_name_and_no','City Head Name & No','fix',false,'text'),
  ('pe_ach_audit','ACH Audit','Biometric','rm','rm_name','RM Name','fix',false,'text'),
  ('pe_ach_audit','ACH Audit','Biometric','tc','total_center','Total Center','fix',false,'numeric'),
  ('pe_ach_audit','ACH Audit','Biometric','tm','total_man','Total Man','fix',false,'numeric'),
  ('pe_ach_audit','ACH Audit','Biometric','shifts','no_of_shifts','No. of shifts','fix',false,'numeric'),
  ('pe_ach_audit','ACH Audit','Biometric','brief','city_head_knows_rm_brief_status','City Head knows RM - brief status','input',false,'text'),
  ('pe_ach_audit','ACH Audit','Biometric','qsh','no_of_shifts_known','No. of shifts known','input',false,'text'),
  ('pe_ach_audit','ACH Audit','Biometric','qrt','knows_reporting_date_and_time','Knows reporting date and time','input',false,'text'),
  ('pe_ach_audit','ACH Audit','Biometric','qdev','knows_the_device_fps_iris_palm','Knows the device (FPS / IRIS / Palm)','input',false,'text'),
  ('pe_ach_audit','ACH Audit','Biometric','qpt','knows_biometric_point_at_entry_inside','Knows biometric point (At Entry / Inside)','input',false,'text'),
  ('pe_ach_audit','ACH Audit','Biometric','kn','knowledge_questions','Knowledge (questions)','calc',false,'numeric'),
  ('pe_ach_audit','ACH Audit','Biometric','kp','pct_knowledge','% Knowledge','calc',true,'numeric'),
  ('pe_ach_audit','ACH Audit','Biometric','cd','call_done_status','Call Done Status','calc',false,'text'),
  ('pe_ach_audit','ACH Audit','Biometric','rem','remark','Remark','input',false,'text'),
  ('pe_ach_audit','ACH Audit','Biometric','aud','auditor_name','Auditor Name','input',false,'text'),
  ('pe_ach_audit','ACH Audit','Biometric','mode','calling_recording_mode','Calling / Recording Mode','input',false,'text'),
  ('pe_ach_audit','ACH Audit','Biometric','dur','duration_seconds','Duration (seconds)','input',false,'numeric'),
  ('pe_ach_audit','ACH Audit','Biometric','rec','recording_url','Recording URL','input',false,'text'),
  ('pe_ach_audit','ACH Audit','Biometric','rmc','rm_call_received','RM Call Received','input',false,'text'),
  ('pe_ach_audit','ACH Audit','Biometric','st0','rm_name_stated_by_operator','RM Name stated by operator','input',false,'text'),
  ('pe_ach_audit','ACH Audit','Biometric','st1','shift_count_stated_by_operator','Shift Count stated by operator','input',false,'text'),
  ('pe_ach_audit','ACH Audit','Biometric','st2','reporting_time_stated_by_operator','Reporting Time stated by operator','input',false,'text'),
  ('pe_ach_audit','ACH Audit','Biometric','st3','biometric_location_stated_by_operator','Biometric Location stated by operator','input',false,'text'),
  ('pe_ach_audit','ACH Audit','Biometric','st4','biometric_service_type_stated_by_operator','Biometric Service Type stated by operator','input',false,'text'),
  ('pe_ach_audit','ACH Audit','Frisking','pc','project_code_shown','Project Code','fix',false,'text'),
  ('pe_ach_audit','ACH Audit','Frisking','state','state','State','fix',false,'text'),
  ('pe_ach_audit','ACH Audit','Frisking','city','city','City','fix',false,'text'),
  ('pe_ach_audit','ACH Audit','Frisking','vendor','vendor_name','Vendor Name','fix',false,'text'),
  ('pe_ach_audit','ACH Audit','Frisking','vm','vm_name','VM Name','fix',false,'text'),
  ('pe_ach_audit','ACH Audit','Frisking','ch','city_head_name_and_no','City Head Name & No','fix',false,'text'),
  ('pe_ach_audit','ACH Audit','Frisking','rm','rm_name','RM Name','fix',false,'text'),
  ('pe_ach_audit','ACH Audit','Frisking','tc','total_center','Total Center','fix',false,'numeric'),
  ('pe_ach_audit','ACH Audit','Frisking','tm','total_man','Total Man','fix',false,'numeric'),
  ('pe_ach_audit','ACH Audit','Frisking','shifts','no_of_shifts','No. of shifts','fix',false,'numeric'),
  ('pe_ach_audit','ACH Audit','Frisking','brief','city_head_knows_rm_brief_status','City Head knows RM - brief status','input',false,'text');
insert into public.pe_columns(tbl, sheet, service, k, col, label, kind, is_pct, typ) values
  ('pe_ach_audit','ACH Audit','Frisking','qsh','no_of_shifts_known','No. of shifts known','input',false,'text'),
  ('pe_ach_audit','ACH Audit','Frisking','qrt','knows_reporting_date_and_time','Knows reporting date and time','input',false,'text'),
  ('pe_ach_audit','ACH Audit','Frisking','qhh','knows_how_hhmd_and_the_enclosure_work','Knows how HHMD and the enclosure work','input',false,'text'),
  ('pe_ach_audit','ACH Audit','Frisking','qpt','knows_frisking_point_at_entry_inside','Knows frisking point (At Entry / Inside)','input',false,'text'),
  ('pe_ach_audit','ACH Audit','Frisking','kn','knowledge_questions','Knowledge (questions)','calc',false,'numeric'),
  ('pe_ach_audit','ACH Audit','Frisking','kp','pct_knowledge','% Knowledge','calc',true,'numeric'),
  ('pe_ach_audit','ACH Audit','Frisking','cd','call_done_status','Call Done Status','calc',false,'text'),
  ('pe_ach_audit','ACH Audit','Frisking','rem','remark','Remark','input',false,'text'),
  ('pe_ach_audit','ACH Audit','Frisking','aud','auditor_name','Auditor Name','input',false,'text'),
  ('pe_ach_audit','ACH Audit','Frisking','mode','calling_recording_mode','Calling / Recording Mode','input',false,'text'),
  ('pe_ach_audit','ACH Audit','Frisking','dur','duration_seconds','Duration (seconds)','input',false,'numeric'),
  ('pe_ach_audit','ACH Audit','Frisking','rec','recording_url','Recording URL','input',false,'text'),
  ('pe_ach_audit','ACH Audit','Frisking','rmc','rm_call_received','RM Call Received','input',false,'text'),
  ('pe_ach_audit','ACH Audit','Frisking','st0','rm_name_stated_by_supervisor','RM Name stated by supervisor','input',false,'text'),
  ('pe_ach_audit','ACH Audit','Frisking','st1','shift_count_stated_by_supervisor','Shift Count stated by supervisor','input',false,'text'),
  ('pe_ach_audit','ACH Audit','Frisking','st2','hhmd_and_frisking_process_awareness','HHMD and Frisking Process Awareness','input',false,'text'),
  ('pe_ach_audit','ACH Audit','Frisking','st3','reporting_time_stated_by_supervisor','Reporting Time stated by supervisor','input',false,'text'),
  ('pe_ach_audit','ACH Audit','Frisking','st4','frisking_location_stated_by_supervisor','Frisking Location stated by supervisor','input',false,'text'),
  ('pe_ach_audit','ACH Audit','CSO','pc','project_code_shown','Project Code','fix',false,'text'),
  ('pe_ach_audit','ACH Audit','CSO','state','state','State','fix',false,'text'),
  ('pe_ach_audit','ACH Audit','CSO','city','city','City','fix',false,'text'),
  ('pe_ach_audit','ACH Audit','CSO','vendor','vendor_name','Vendor Name','fix',false,'text'),
  ('pe_ach_audit','ACH Audit','CSO','vm','vm_name','VM Name','fix',false,'text'),
  ('pe_ach_audit','ACH Audit','CSO','ch','city_head_name_and_no','City Head Name & No','fix',false,'text'),
  ('pe_ach_audit','ACH Audit','CSO','rm','rm_name','RM Name','fix',false,'text'),
  ('pe_ach_audit','ACH Audit','CSO','tc','total_center','Total Center','fix',false,'numeric'),
  ('pe_ach_audit','ACH Audit','CSO','tm','total_man','Total Man','fix',false,'numeric'),
  ('pe_ach_audit','ACH Audit','CSO','shifts','no_of_shifts','No. of shifts','fix',false,'numeric'),
  ('pe_ach_audit','ACH Audit','CSO','brief','city_head_knows_rm_brief_status','City Head knows RM - brief status','input',false,'text'),
  ('pe_ach_audit','ACH Audit','CSO','qrt','knows_reporting_date_and_time','Knows reporting date and time','input',false,'text'),
  ('pe_ach_audit','ACH Audit','CSO','qhh','knows_how_hhmd_and_the_enclosure_work','Knows how HHMD and the enclosure work','input',false,'text'),
  ('pe_ach_audit','ACH Audit','CSO','qsh','no_of_shifts_known','No. of shifts known','input',false,'text'),
  ('pe_ach_audit','ACH Audit','CSO','qgf','knows_how_to_fill_the_google_link_form','Knows how to fill the Google link form','input',false,'text'),
  ('pe_ach_audit','ACH Audit','CSO','qdev','knows_the_device_fps_iris_palm','Knows the device (FPS / IRIS / Palm)','input',false,'text'),
  ('pe_ach_audit','ACH Audit','CSO','qpt','knows_biometric_point_at_entry_inside','Knows biometric point (At Entry / Inside)','input',false,'text'),
  ('pe_ach_audit','ACH Audit','CSO','kn','knowledge_questions','Knowledge (questions)','calc',false,'numeric'),
  ('pe_ach_audit','ACH Audit','CSO','kp','pct_knowledge','% Knowledge','calc',true,'numeric'),
  ('pe_ach_audit','ACH Audit','CSO','cd','call_done_status','Call Done Status','calc',false,'text'),
  ('pe_ach_audit','ACH Audit','CSO','rem','remark','Remark','input',false,'text'),
  ('pe_ach_audit','ACH Audit','CSO','aud','auditor_name','Auditor Name','input',false,'text');
insert into public.pe_columns(tbl, sheet, service, k, col, label, kind, is_pct, typ) values
  ('pe_ach_audit','ACH Audit','CSO','mode','calling_recording_mode','Calling / Recording Mode','input',false,'text'),
  ('pe_ach_audit','ACH Audit','CSO','dur','duration_seconds','Duration (seconds)','input',false,'numeric'),
  ('pe_ach_audit','ACH Audit','CSO','rec','recording_url','Recording URL','input',false,'text'),
  ('pe_ach_audit','ACH Audit','CSO','rmc','rm_call_received','RM Call Received','input',false,'text'),
  ('pe_ach_audit','ACH Audit','CSO','st0','rm_name_stated_by_cso','RM Name stated by CSO','input',false,'text'),
  ('pe_ach_audit','ACH Audit','CSO','st1','hhmd_frisking_awareness','HHMD Frisking Awareness','input',false,'text'),
  ('pe_ach_audit','ACH Audit','CSO','st2','reporting_time_awareness','Reporting Time Awareness','input',false,'text'),
  ('pe_ach_audit','ACH Audit','CSO','st3','google_link_form_awareness','Google Link Form Awareness','input',false,'text'),
  ('pe_ach_audit','ACH Audit','CSO','st4','reporting_time_stated_by_cso','Reporting Time stated by CSO','input',false,'text'),
  ('pe_ach_audit','ACH Audit','CSO','st5','biometric_service_stated_by_cso','Biometric Service stated by CSO','input',false,'text'),
  ('pe_ach_audit','ACH Audit','CSO','st6','biometric_location_stated_by_cso','Biometric Location stated by CSO','input',false,'text'),
  ('pe_ach_audit','ACH Audit','CSO','st7','shift_count_stated_by_cso','Shift Count stated by CSO','input',false,'text'),
  ('pe_rm_am_audit','RM & AM Audit','Biometric','pc','project','Project','fix',false,'text'),
  ('pe_rm_am_audit','RM & AM Audit','Biometric','rm','rm_name','RM Name','fix',false,'text'),
  ('pe_rm_am_audit','RM & AM Audit','Biometric','am','am_name','AM Name','fix',false,'text'),
  ('pe_rm_am_audit','RM & AM Audit','Biometric','amId','am_id','AM ID','fix',false,'text'),
  ('pe_rm_am_audit','RM & AM Audit','Biometric','state','state','State','fix',false,'text'),
  ('pe_rm_am_audit','RM & AM Audit','Biometric','city','city','City','fix',false,'text'),
  ('pe_rm_am_audit','RM & AM Audit','Biometric','vendor','vendor','Vendor','fix',false,'text'),
  ('pe_rm_am_audit','RM & AM Audit','Biometric','ch','ach_name_and_no','ACH Name & No','fix',false,'text'),
  ('pe_rm_am_audit','RM & AM Audit','Biometric','n','no_of_centers_allotted','No of centers allotted','fix',false,'numeric'),
  ('pe_rm_am_audit','RM & AM Audit','Biometric','mp','manpower_count','Manpower count','fix',false,'numeric'),
  ('pe_rm_am_audit','RM & AM Audit','Biometric','loc','biometric_location','Biometric Location','input',false,'text'),
  ('pe_rm_am_audit','RM & AM Audit','Biometric','c0','class_room_planner_shared','Class Room Planner Shared','input',false,'text'),
  ('pe_rm_am_audit','RM & AM Audit','Biometric','c1','group_created','Group Created','input',false,'text'),
  ('pe_rm_am_audit','RM & AM Audit','Biometric','c2','am_saved_supervisor_contact','AM saved Supervisor contact','input',false,'text'),
  ('pe_rm_am_audit','RM & AM Audit','Biometric','c3','am_saved_city_head_contact','AM saved City Head contact','input',false,'text'),
  ('pe_rm_am_audit','RM & AM Audit','Biometric','c4','credentials_shared_to_city_head','Credentials shared to City Head','input',false,'text'),
  ('pe_rm_am_audit','RM & AM Audit','Biometric','c5','interactive_normal_video_shared','Interactive / Normal Video Shared','input',false,'text'),
  ('pe_rm_am_audit','RM & AM Audit','Biometric','c6','correct_csr_format_shared','Correct CSR format shared','input',false,'text'),
  ('pe_rm_am_audit','RM & AM Audit','Biometric','c7','hologram_info','Hologram Info','input',false,'text'),
  ('pe_rm_am_audit','RM & AM Audit','Biometric','c8','rm_saved_city_head_contact','RM saved City Head contact','input',false,'text'),
  ('pe_rm_am_audit','RM & AM Audit','Biometric','c9','rm_shared_video_to_city_head','RM shared video to City Head','input',false,'text'),
  ('pe_rm_am_audit','RM & AM Audit','Biometric','fin','final','Final','calc',false,'numeric'),
  ('pe_rm_am_audit','RM & AM Audit','Biometric','fp','final_pct','Final %','calc',true,'numeric'),
  ('pe_rm_am_audit','RM & AM Audit','Biometric','rma','rm_allotment','RM Allotment','input',false,'text'),
  ('pe_rm_am_audit','RM & AM Audit','Biometric','ama','am_allotment','AM Allotment','input',false,'text'),
  ('pe_rm_am_audit','RM & AM Audit','Biometric','rem','remarks','Remarks','input',false,'text'),
  ('pe_rm_am_audit','RM & AM Audit','Frisking','pc','project','Project','fix',false,'text'),
  ('pe_rm_am_audit','RM & AM Audit','Frisking','rm','rm_name','RM Name','fix',false,'text');
insert into public.pe_columns(tbl, sheet, service, k, col, label, kind, is_pct, typ) values
  ('pe_rm_am_audit','RM & AM Audit','Frisking','am','am_name','AM Name','fix',false,'text'),
  ('pe_rm_am_audit','RM & AM Audit','Frisking','amId','am_id','AM ID','fix',false,'text'),
  ('pe_rm_am_audit','RM & AM Audit','Frisking','state','state','State','fix',false,'text'),
  ('pe_rm_am_audit','RM & AM Audit','Frisking','city','city','City','fix',false,'text'),
  ('pe_rm_am_audit','RM & AM Audit','Frisking','vendor','vendor','Vendor','fix',false,'text'),
  ('pe_rm_am_audit','RM & AM Audit','Frisking','ch','ach_name_and_no','ACH Name & No','fix',false,'text'),
  ('pe_rm_am_audit','RM & AM Audit','Frisking','n','no_of_centers_allotted','No of centers allotted','fix',false,'numeric'),
  ('pe_rm_am_audit','RM & AM Audit','Frisking','mp','manpower_count','Manpower count','fix',false,'numeric'),
  ('pe_rm_am_audit','RM & AM Audit','Frisking','c0','group_created','Group Created','input',false,'text'),
  ('pe_rm_am_audit','RM & AM Audit','Frisking','c1','am_saved_head_guard_contact','AM saved Head Guard contact','input',false,'text'),
  ('pe_rm_am_audit','RM & AM Audit','Frisking','c2','am_saved_city_head_contact','AM saved City Head contact','input',false,'text'),
  ('pe_rm_am_audit','RM & AM Audit','Frisking','c3','interactive_normal_video_shared','Interactive / Normal Video Shared','input',false,'text'),
  ('pe_rm_am_audit','RM & AM Audit','Frisking','c4','material_handover_shared','Material handover shared','input',false,'text'),
  ('pe_rm_am_audit','RM & AM Audit','Frisking','c5','correct_csr_format_shared','Correct CSR format shared','input',false,'text'),
  ('pe_rm_am_audit','RM & AM Audit','Frisking','c6','rm_saved_city_head_contact','RM saved City Head contact','input',false,'text'),
  ('pe_rm_am_audit','RM & AM Audit','Frisking','c7','rm_shared_video_to_city_head','RM shared video to City Head','input',false,'text'),
  ('pe_rm_am_audit','RM & AM Audit','Frisking','fin','final','Final','calc',false,'numeric'),
  ('pe_rm_am_audit','RM & AM Audit','Frisking','fp','final_pct','Final %','calc',true,'numeric'),
  ('pe_rm_am_audit','RM & AM Audit','Frisking','rma','rm_allotment','RM Allotment','input',false,'text'),
  ('pe_rm_am_audit','RM & AM Audit','Frisking','ama','am_allotment','AM Allotment','input',false,'text'),
  ('pe_rm_am_audit','RM & AM Audit','Frisking','rem','remarks','Remarks','input',false,'text'),
  ('pe_rm_am_audit','RM & AM Audit','CSO','pc','project','Project','fix',false,'text'),
  ('pe_rm_am_audit','RM & AM Audit','CSO','rm','rm_name','RM Name','fix',false,'text'),
  ('pe_rm_am_audit','RM & AM Audit','CSO','am','am_name','AM Name','fix',false,'text'),
  ('pe_rm_am_audit','RM & AM Audit','CSO','amId','am_id','AM ID','fix',false,'text'),
  ('pe_rm_am_audit','RM & AM Audit','CSO','state','state','State','fix',false,'text'),
  ('pe_rm_am_audit','RM & AM Audit','CSO','city','city','City','fix',false,'text'),
  ('pe_rm_am_audit','RM & AM Audit','CSO','vendor','vendor','Vendor','fix',false,'text'),
  ('pe_rm_am_audit','RM & AM Audit','CSO','ch','ach_name_and_no','ACH Name & No','fix',false,'text'),
  ('pe_rm_am_audit','RM & AM Audit','CSO','n','no_of_centers_allotted','No of centers allotted','fix',false,'numeric'),
  ('pe_rm_am_audit','RM & AM Audit','CSO','mp','manpower_count','Manpower count','fix',false,'numeric'),
  ('pe_rm_am_audit','RM & AM Audit','CSO','c0','group_created','Group Created','input',false,'text'),
  ('pe_rm_am_audit','RM & AM Audit','CSO','c1','am_saved_jco_contact','AM saved JCO contact','input',false,'text'),
  ('pe_rm_am_audit','RM & AM Audit','CSO','c2','am_saved_city_head_contact','AM saved City Head contact','input',false,'text'),
  ('pe_rm_am_audit','RM & AM Audit','CSO','c3','correct_training_video','Correct Training Video','input',false,'text'),
  ('pe_rm_am_audit','RM & AM Audit','CSO','c4','link_shared_in_group','Link shared in group','input',false,'text'),
  ('pe_rm_am_audit','RM & AM Audit','CSO','c5','rm_saved_city_head_contact','RM saved City Head contact','input',false,'text'),
  ('pe_rm_am_audit','RM & AM Audit','CSO','c6','rm_shared_video_to_city_head','RM shared video to City Head','input',false,'text'),
  ('pe_rm_am_audit','RM & AM Audit','CSO','fin','final','Final','calc',false,'numeric'),
  ('pe_rm_am_audit','RM & AM Audit','CSO','fp','final_pct','Final %','calc',true,'numeric');
insert into public.pe_columns(tbl, sheet, service, k, col, label, kind, is_pct, typ) values
  ('pe_rm_am_audit','RM & AM Audit','CSO','rma','rm_allotment','RM Allotment','input',false,'text'),
  ('pe_rm_am_audit','RM & AM Audit','CSO','ama','am_allotment','AM Allotment','input',false,'text'),
  ('pe_rm_am_audit','RM & AM Audit','CSO','rem','remarks','Remarks','input',false,'text'),
  ('pe_selfie_audit','Selfie Audit','Biometric','client','client_code','Client Code','fix',false,'text'),
  ('pe_selfie_audit','Selfie Audit','Biometric','code','center_code','Center Code','fix',false,'text'),
  ('pe_selfie_audit','Selfie Audit','Biometric','name','center_name','Center Name','fix',false,'text'),
  ('pe_selfie_audit','Selfie Audit','Biometric','city','city','City','fix',false,'text'),
  ('pe_selfie_audit','Selfie Audit','Biometric','state','state','State','fix',false,'text'),
  ('pe_selfie_audit','Selfie Audit','Biometric','rm','rm_name','RM Name','fix',false,'text'),
  ('pe_selfie_audit','Selfie Audit','Biometric','am','am_name','AM Name','fix',false,'text'),
  ('pe_selfie_audit','Selfie Audit','Biometric','vendor','vendor_name','Vendor Name','fix',false,'text'),
  ('pe_selfie_audit','Selfie Audit','Biometric','vm','vm_name','VM Name','fix',false,'text'),
  ('pe_selfie_audit','Selfie Audit','Biometric','ch','ach_name_and_no','ACH Name & No','fix',false,'text'),
  ('pe_selfie_audit','Selfie Audit','Biometric','req','total_bio_op_required','Total Bio OP Required','fix',false,'numeric'),
  ('pe_selfie_audit','Selfie Audit','Biometric','reached','manpower_reached_exam_day_calling','Manpower Reached (Exam day Calling)','fix',false,'numeric'),
  ('pe_selfie_audit','Selfie Audit','Biometric','date','exam_date','Exam Date','fix',false,'date'),
  ('pe_selfie_audit','Selfie Audit','Biometric','shifts','shifts','Shifts','fix',false,'text'),
  ('pe_selfie_audit','Selfie Audit','Biometric','gt','geo_tag_time','Geo-Tag Time','input',false,'text'),
  ('pe_selfie_audit','Selfie Audit','Biometric','gs','geo_tagging_selfie','Geo Tagging Selfie','input',false,'text'),
  ('pe_selfie_audit','Selfie Audit','Biometric','rc','manpower_reached_count','Manpower Reached Count','input',false,'numeric'),
  ('pe_selfie_audit','Selfie Audit','Biometric','ic','improper_manpower_count','Improper Manpower Count','input',false,'numeric'),
  ('pe_selfie_audit','Selfie Audit','Biometric','pr','proper_manpower_count','Proper Manpower Count','calc',false,'numeric'),
  ('pe_selfie_audit','Selfie Audit','Biometric','rem','remarks','Remarks','input',false,'text'),
  ('pe_selfie_audit','Selfie Audit','Biometric','orem','other_remarks','Other Remarks','input',false,'text'),
  ('pe_selfie_audit','Selfie Audit','Biometric','aud','auditor_name_and_contact','Auditor Name & Contact','input',false,'text'),
  ('pe_selfie_audit','Selfie Audit','Biometric','exs','exit_selfie_exam_day_calling','Exit Selfie (Exam day Calling)','fix',false,'text'),
  ('pe_selfie_audit','Selfie Audit','Biometric','ex','exit_selfie','Exit Selfie','input',false,'text'),
  ('pe_selfie_audit','Selfie Audit','Biometric','exc','exit_selfie_count','Exit Selfie Count','calc',false,'numeric'),
  ('pe_selfie_audit','Selfie Audit','Biometric','vc','vc','VC','fix',false,'text'),
  ('pe_selfie_audit','Selfie Audit','Biometric','sup','supervisor_name_and_number','Supervisor Name & Number','fix',false,'text'),
  ('pe_selfie_audit','Selfie Audit','Frisking','client','client_code','Client Code','fix',false,'text'),
  ('pe_selfie_audit','Selfie Audit','Frisking','code','center_code','Center Code','fix',false,'text'),
  ('pe_selfie_audit','Selfie Audit','Frisking','name','center_name','Center Name','fix',false,'text'),
  ('pe_selfie_audit','Selfie Audit','Frisking','city','city','City','fix',false,'text'),
  ('pe_selfie_audit','Selfie Audit','Frisking','state','state','State','fix',false,'text'),
  ('pe_selfie_audit','Selfie Audit','Frisking','rm','rm_name','RM Name','fix',false,'text'),
  ('pe_selfie_audit','Selfie Audit','Frisking','am','am_name','AM Name','fix',false,'text'),
  ('pe_selfie_audit','Selfie Audit','Frisking','vendor','vendor_name','Vendor Name','fix',false,'text'),
  ('pe_selfie_audit','Selfie Audit','Frisking','vm','vm_name','VM Name','fix',false,'text'),
  ('pe_selfie_audit','Selfie Audit','Frisking','ch','ach_name_and_no','ACH Name & No','fix',false,'text');
insert into public.pe_columns(tbl, sheet, service, k, col, label, kind, is_pct, typ) values
  ('pe_selfie_audit','Selfie Audit','Frisking','male','no_guard_m','# Guard (M)','fix',false,'numeric'),
  ('pe_selfie_audit','Selfie Audit','Frisking','female','no_guard_f','# Guard (F)','fix',false,'numeric'),
  ('pe_selfie_audit','Selfie Audit','Frisking','bag','crowd_baggage','Crowd / Baggage','fix',false,'numeric'),
  ('pe_selfie_audit','Selfie Audit','Frisking','req','total_guards_required','Total Guards Required','fix',false,'numeric'),
  ('pe_selfie_audit','Selfie Audit','Frisking','reached','manpower_reached_exam_day_calling','Manpower Reached (Exam day Calling)','fix',false,'numeric'),
  ('pe_selfie_audit','Selfie Audit','Frisking','date','exam_date','Exam Date','fix',false,'date'),
  ('pe_selfie_audit','Selfie Audit','Frisking','shifts','shifts','Shifts','fix',false,'text'),
  ('pe_selfie_audit','Selfie Audit','Frisking','gt','geo_tag_time','Geo-Tag Time','input',false,'text'),
  ('pe_selfie_audit','Selfie Audit','Frisking','gs','geo_tagging_selfie','Geo Tagging Selfie','input',false,'text'),
  ('pe_selfie_audit','Selfie Audit','Frisking','rc','manpower_reached_count','Manpower Reached Count','input',false,'numeric'),
  ('pe_selfie_audit','Selfie Audit','Frisking','ic','improper_manpower_count','Improper Manpower Count','input',false,'numeric'),
  ('pe_selfie_audit','Selfie Audit','Frisking','pr','proper_manpower_count','Proper Manpower Count','calc',false,'numeric'),
  ('pe_selfie_audit','Selfie Audit','Frisking','q','quality_of_guards','Quality of Guards','input',false,'text'),
  ('pe_selfie_audit','Selfie Audit','Frisking','gc','guards_criteria','Guards Criteria','input',false,'text'),
  ('pe_selfie_audit','Selfie Audit','Frisking','iss','issues','Issues','input',false,'text'),
  ('pe_selfie_audit','Selfie Audit','Frisking','rem','remarks','Remarks','input',false,'text'),
  ('pe_selfie_audit','Selfie Audit','Frisking','orem','other_remarks','Other Remarks','input',false,'text'),
  ('pe_selfie_audit','Selfie Audit','Frisking','aud','auditor_name_and_contact','Auditor Name & Contact','input',false,'text'),
  ('pe_selfie_audit','Selfie Audit','Frisking','exs','exit_selfie_exam_day_calling','Exit Selfie (Exam day Calling)','fix',false,'text'),
  ('pe_selfie_audit','Selfie Audit','Frisking','ex','exit_selfie','Exit Selfie','input',false,'text'),
  ('pe_selfie_audit','Selfie Audit','Frisking','exc','exit_selfie_count','Exit Selfie Count','calc',false,'numeric'),
  ('pe_selfie_audit','Selfie Audit','Frisking','vc','vc','VC','fix',false,'text'),
  ('pe_selfie_audit','Selfie Audit','Frisking','sup','head_guard_name_and_number','Head Guard Name & Number','fix',false,'text'),
  ('pe_selfie_audit','Selfie Audit','CSO','client','client_code','Client Code','fix',false,'text'),
  ('pe_selfie_audit','Selfie Audit','CSO','code','center_code','Center Code','fix',false,'text'),
  ('pe_selfie_audit','Selfie Audit','CSO','name','center_name','Center Name','fix',false,'text'),
  ('pe_selfie_audit','Selfie Audit','CSO','city','city','City','fix',false,'text'),
  ('pe_selfie_audit','Selfie Audit','CSO','state','state','State','fix',false,'text'),
  ('pe_selfie_audit','Selfie Audit','CSO','rm','rm_name','RM Name','fix',false,'text'),
  ('pe_selfie_audit','Selfie Audit','CSO','am','am_name','AM Name','fix',false,'text'),
  ('pe_selfie_audit','Selfie Audit','CSO','vendor','vendor_name','Vendor Name','fix',false,'text'),
  ('pe_selfie_audit','Selfie Audit','CSO','vm','vm_name','VM Name','fix',false,'text'),
  ('pe_selfie_audit','Selfie Audit','CSO','ch','ach_name_and_no','ACH Name & No','fix',false,'text'),
  ('pe_selfie_audit','Selfie Audit','CSO','req','total_cso_required','Total CSO Required','fix',false,'numeric'),
  ('pe_selfie_audit','Selfie Audit','CSO','reached','manpower_reached_exam_day_calling','Manpower Reached (Exam day Calling)','fix',false,'numeric'),
  ('pe_selfie_audit','Selfie Audit','CSO','date','exam_date','Exam Date','fix',false,'date'),
  ('pe_selfie_audit','Selfie Audit','CSO','shifts','shifts','Shifts','fix',false,'text'),
  ('pe_selfie_audit','Selfie Audit','CSO','gt','geo_tag_time','Geo-Tag Time','input',false,'text'),
  ('pe_selfie_audit','Selfie Audit','CSO','gs','geo_tagging_selfie','Geo Tagging Selfie','input',false,'text'),
  ('pe_selfie_audit','Selfie Audit','CSO','rc','manpower_reached_count','Manpower Reached Count','input',false,'numeric');
insert into public.pe_columns(tbl, sheet, service, k, col, label, kind, is_pct, typ) values
  ('pe_selfie_audit','Selfie Audit','CSO','ic','improper_manpower_count','Improper Manpower Count','input',false,'numeric'),
  ('pe_selfie_audit','Selfie Audit','CSO','pr','proper_manpower_count','Proper Manpower Count','calc',false,'numeric'),
  ('pe_selfie_audit','Selfie Audit','CSO','age','age_criteria','Age Criteria','input',false,'text'),
  ('pe_selfie_audit','Selfie Audit','CSO','gr','groomed_not_groomed','Groomed / Not Groomed','input',false,'text'),
  ('pe_selfie_audit','Selfie Audit','CSO','rem','remarks','Remarks','input',false,'text'),
  ('pe_selfie_audit','Selfie Audit','CSO','orem','other_remarks','Other Remarks','input',false,'text'),
  ('pe_selfie_audit','Selfie Audit','CSO','aud','auditor_name_and_contact','Auditor Name & Contact','input',false,'text'),
  ('pe_selfie_audit','Selfie Audit','CSO','exs','exit_selfie_exam_day_calling','Exit Selfie (Exam day Calling)','fix',false,'text'),
  ('pe_selfie_audit','Selfie Audit','CSO','ex','exit_selfie','Exit Selfie','input',false,'text'),
  ('pe_selfie_audit','Selfie Audit','CSO','exc','exit_selfie_count','Exit Selfie Count','calc',false,'numeric'),
  ('pe_selfie_audit','Selfie Audit','CSO','vc','vc','VC','fix',false,'text'),
  ('pe_selfie_audit','Selfie Audit','CSO','sup','jco_name_and_no','JCO Name & No','fix',false,'text'),
  ('pe_reporting_time','Reporting Time','Biometric','role','role','Role','fix',false,'text'),
  ('pe_reporting_time','Reporting Time','Biometric','name','name','Name','fix',false,'text'),
  ('pe_reporting_time','Reporting Time','Biometric','rm','rm','RM','fix',false,'text'),
  ('pe_reporting_time','Reporting Time','Biometric','pm','assigned_by_pm','Assigned by PM','calc',false,'text'),
  ('pe_reporting_time','Reporting Time','Biometric','t','reported_at_hh_mm_or_on_time','Reported at (HH:MM or "On time")','input',false,'text'),
  ('pe_reporting_time','Reporting Time','Biometric','rp','reporting_pct','Reporting %','calc',true,'numeric'),
  ('pe_reporting_time','Reporting Time','Biometric','rem','remarks','Remarks','input',false,'text'),
  ('pe_reporting_time','Reporting Time','Biometric','pm','setting_pm','Reporting time assigned by PM (e.g. 05:30)','set',false,'text'),
  ('pe_reporting_time','Reporting Time','Frisking','role','role','Role','fix',false,'text'),
  ('pe_reporting_time','Reporting Time','Frisking','name','name','Name','fix',false,'text'),
  ('pe_reporting_time','Reporting Time','Frisking','rm','rm','RM','fix',false,'text'),
  ('pe_reporting_time','Reporting Time','Frisking','pm','assigned_by_pm','Assigned by PM','calc',false,'text'),
  ('pe_reporting_time','Reporting Time','Frisking','t','reported_at_hh_mm_or_on_time','Reported at (HH:MM or "On time")','input',false,'text'),
  ('pe_reporting_time','Reporting Time','Frisking','rp','reporting_pct','Reporting %','calc',true,'numeric'),
  ('pe_reporting_time','Reporting Time','Frisking','rem','remarks','Remarks','input',false,'text'),
  ('pe_reporting_time','Reporting Time','Frisking','pm','setting_pm','Reporting time assigned by PM (e.g. 05:30)','set',false,'text'),
  ('pe_reporting_time','Reporting Time','CSO','role','role','Role','fix',false,'text'),
  ('pe_reporting_time','Reporting Time','CSO','name','name','Name','fix',false,'text'),
  ('pe_reporting_time','Reporting Time','CSO','rm','rm','RM','fix',false,'text'),
  ('pe_reporting_time','Reporting Time','CSO','pm','assigned_by_pm','Assigned by PM','calc',false,'text'),
  ('pe_reporting_time','Reporting Time','CSO','t','reported_at_hh_mm_or_on_time','Reported at (HH:MM or "On time")','input',false,'text'),
  ('pe_reporting_time','Reporting Time','CSO','rp','reporting_pct','Reporting %','calc',true,'numeric'),
  ('pe_reporting_time','Reporting Time','CSO','rem','remarks','Remarks','input',false,'text'),
  ('pe_reporting_time','Reporting Time','CSO','pm','setting_pm','Reporting time assigned by PM (e.g. 05:30)','set',false,'text'),
  ('pe_project_stats_rm','Project Stats','Biometric','pc','project_code_shown','Project Code','fix',false,'text'),
  ('pe_project_stats_rm','Project Stats','Biometric','rm','rm_name','RM Name','fix',false,'text'),
  ('pe_project_stats_rm','Project Stats','Biometric','maxC','max_centers','Max centers','fix',false,'numeric'),
  ('pe_project_stats_rm','Project Stats','Biometric','maxOp','max_opr_count','Max Opr Count','fix',false,'numeric');
insert into public.pe_columns(tbl, sheet, service, k, col, label, kind, is_pct, typ) values
  ('pe_project_stats_rm','Project Stats','Biometric','tcAll','total_centers_all_day','Total Centers All Day','fix',false,'numeric'),
  ('pe_project_stats_rm','Project Stats','Biometric','toAll','total_opr_all_day','Total Opr All Day','fix',false,'numeric'),
  ('pe_project_stats_rm','Project Stats','Biometric','conf','manpower_confirmed','Manpower Confirmed','fix',false,'numeric'),
  ('pe_project_stats_rm','Project Stats','Biometric','confp','manpower_confirmed_pct','Manpower Confirmed %','calc',true,'numeric'),
  ('pe_project_stats_rm','Project Stats','Biometric','aad','aadhaar_no_received','Aadhaar no. received','fix',false,'numeric'),
  ('pe_project_stats_rm','Project Stats','Biometric','aadp','pct_aadhaar_received','% Aadhaar received','calc',true,'numeric'),
  ('pe_project_stats_rm','Project Stats','Biometric','photo','op_photo_received','OP Photo Received','fix',false,'numeric'),
  ('pe_project_stats_rm','Project Stats','Biometric','php','op_photo_pct','OP Photo %','calc',true,'numeric'),
  ('pe_project_stats_rm','Project Stats','Biometric','mock','no_of_mock_done','No. of mock done','fix',false,'numeric'),
  ('pe_project_stats_rm','Project Stats','Biometric','mkp','pct_of_mock_done','% of mock done','calc',true,'numeric'),
  ('pe_project_stats_rm','Project Stats','Biometric','shiftC','total_centers_in_all_shifts','Total centers in all shifts','fix',false,'numeric'),
  ('pe_project_stats_rm','Project Stats','Biometric','dd','centers_dd_done_lt_op','Centers DD done < OP','input',false,'numeric'),
  ('pe_project_stats_rm','Project Stats','Biometric','prof','centers_profile_created','Centers profile created','input',false,'numeric'),
  ('pe_project_stats_rm','Project Stats','Biometric','tr','transactions_done_lt_op','Transactions done < OP','input',false,'numeric'),
  ('pe_project_stats_rm','Project Stats','Biometric','mat','no_of_centers_matched','No. of centers matched','input',false,'numeric'),
  ('pe_project_stats_rm','Project Stats','Biometric','pres','present_candidates','Present candidates','input',false,'numeric'),
  ('pe_project_stats_rm','Project Stats','Biometric','miss','missed_candidates','Missed candidates','input',false,'numeric'),
  ('pe_project_stats_rm','Project Stats','Biometric','rep','rm_reporting_pct','RM Reporting %','calc',true,'numeric'),
  ('pe_project_stats_rm','Project Stats','Biometric','amn','no_of_am_s_allotted','No. of AM''s allotted','fix',false,'numeric'),
  ('pe_project_stats_rm','Project Stats','Biometric','amp','pct_of_am_s_reported_on_time','% of AM''s reported on time','calc',true,'numeric'),
  ('pe_project_stats_rm','Project Stats','Biometric','csr','no_of_proper_csr_received','No. of proper CSR received','fix',false,'numeric'),
  ('pe_project_stats_rm','Project Stats','Biometric','csrp','pct_of_proper_csr_received','% of proper CSR received','calc',true,'numeric'),
  ('pe_project_stats_rm','Project Stats','Biometric','marks','rm_marks','RM Marks','calc',true,'numeric'),
  ('pe_project_stats_rm','Project Stats','Biometric','rank','ranking','Ranking','calc',false,'numeric'),
  ('pe_project_stats_rm','Project Stats','Frisking','pc','project_code_shown','Project Code','fix',false,'text'),
  ('pe_project_stats_rm','Project Stats','Frisking','rm','rm_name','RM Name','fix',false,'text'),
  ('pe_project_stats_rm','Project Stats','Frisking','maxC','max_centers','Max centers','fix',false,'numeric'),
  ('pe_project_stats_rm','Project Stats','Frisking','maxOp','max_opr_count','Max Opr Count','fix',false,'numeric'),
  ('pe_project_stats_rm','Project Stats','Frisking','tcAll','total_centers_all_day','Total Centers All Day','fix',false,'numeric'),
  ('pe_project_stats_rm','Project Stats','Frisking','toAll','total_opr_all_day','Total Opr All Day','fix',false,'numeric'),
  ('pe_project_stats_rm','Project Stats','Frisking','conf','manpower_confirmed','Manpower Confirmed','fix',false,'numeric'),
  ('pe_project_stats_rm','Project Stats','Frisking','confp','manpower_confirmed_pct','Manpower Confirmed %','calc',true,'numeric'),
  ('pe_project_stats_rm','Project Stats','Frisking','aad','aadhaar_no_received','Aadhaar no. received','fix',false,'numeric'),
  ('pe_project_stats_rm','Project Stats','Frisking','aadp','pct_aadhaar_received','% Aadhaar received','calc',true,'numeric'),
  ('pe_project_stats_rm','Project Stats','Frisking','mock','no_of_mock_done','No. of mock done','fix',false,'numeric'),
  ('pe_project_stats_rm','Project Stats','Frisking','mkp','pct_of_mock_done','% of mock done','calc',true,'numeric'),
  ('pe_project_stats_rm','Project Stats','Frisking','chat','chatbot_responses','Chatbot responses','input',false,'numeric'),
  ('pe_project_stats_rm','Project Stats','Frisking','uni','centers_where_guards_are_in_uniform','Centers where guards are in uniform','input',false,'numeric'),
  ('pe_project_stats_rm','Project Stats','Frisking','enc','enclosure_image_received','Enclosure image received','input',false,'numeric'),
  ('pe_project_stats_rm','Project Stats','Frisking','mh','material_handover_photo_received_centers','Material handover photo received centers','input',false,'numeric');
insert into public.pe_columns(tbl, sheet, service, k, col, label, kind, is_pct, typ) values
  ('pe_project_stats_rm','Project Stats','Frisking','less','centers_where_guards_are_less_than_required','Centers where guards are less than required','input',false,'numeric'),
  ('pe_project_stats_rm','Project Stats','Frisking','rep','rm_reporting_pct','RM Reporting %','calc',true,'numeric'),
  ('pe_project_stats_rm','Project Stats','Frisking','amn','no_of_am_s_allotted','No. of AM''s allotted','fix',false,'numeric'),
  ('pe_project_stats_rm','Project Stats','Frisking','amp','pct_of_am_s_reported_on_time','% of AM''s reported on time','calc',true,'numeric'),
  ('pe_project_stats_rm','Project Stats','Frisking','csr','no_of_proper_csr_received','No. of proper CSR received','fix',false,'numeric'),
  ('pe_project_stats_rm','Project Stats','Frisking','csrp','pct_of_proper_csr_received','% of proper CSR received','calc',true,'numeric'),
  ('pe_project_stats_rm','Project Stats','Frisking','marks','rm_marks','RM Marks','calc',true,'numeric'),
  ('pe_project_stats_rm','Project Stats','Frisking','rank','ranking','Ranking','calc',false,'numeric'),
  ('pe_project_stats_rm','Project Stats','CSO','pc','project_code_shown','Project Code','fix',false,'text'),
  ('pe_project_stats_rm','Project Stats','CSO','rm','rm_name','RM Name','fix',false,'text'),
  ('pe_project_stats_rm','Project Stats','CSO','maxC','max_centers','Max centers','fix',false,'numeric'),
  ('pe_project_stats_rm','Project Stats','CSO','maxOp','max_opr_count','Max Opr Count','fix',false,'numeric'),
  ('pe_project_stats_rm','Project Stats','CSO','tcAll','total_centers_all_day','Total Centers All Day','fix',false,'numeric'),
  ('pe_project_stats_rm','Project Stats','CSO','toAll','total_opr_all_day','Total Opr All Day','fix',false,'numeric'),
  ('pe_project_stats_rm','Project Stats','CSO','conf','manpower_confirmed','Manpower Confirmed','fix',false,'numeric'),
  ('pe_project_stats_rm','Project Stats','CSO','confp','manpower_confirmed_pct','Manpower Confirmed %','calc',true,'numeric'),
  ('pe_project_stats_rm','Project Stats','CSO','aad','aadhaar_no_received','Aadhaar no. received','fix',false,'numeric'),
  ('pe_project_stats_rm','Project Stats','CSO','aadp','pct_aadhaar_received','% Aadhaar received','calc',true,'numeric'),
  ('pe_project_stats_rm','Project Stats','CSO','age30','jcos_30_years_or_above','JCOs 30 years or above','fix',false,'numeric'),
  ('pe_project_stats_rm','Project Stats','CSO','a3p','pct_jcos_30_years_or_above','% JCOs 30 years or above','calc',true,'numeric'),
  ('pe_project_stats_rm','Project Stats','CSO','grad','manpower_with_graduation','Manpower with graduation','input',false,'numeric'),
  ('pe_project_stats_rm','Project Stats','CSO','gf','responses_on_the_google_form_link','Responses on the Google form link','input',false,'numeric'),
  ('pe_project_stats_rm','Project Stats','CSO','rep','rm_reporting_pct','RM Reporting %','calc',true,'numeric'),
  ('pe_project_stats_rm','Project Stats','CSO','amn','no_of_am_s_allotted','No. of AM''s allotted','fix',false,'numeric'),
  ('pe_project_stats_rm','Project Stats','CSO','amp','pct_of_am_s_reported_on_time','% of AM''s reported on time','calc',true,'numeric'),
  ('pe_project_stats_rm','Project Stats','CSO','marks','rm_marks','RM Marks','calc',true,'numeric'),
  ('pe_project_stats_rm','Project Stats','CSO','rank','ranking','Ranking','calc',false,'numeric'),
  ('pe_project_stats_vm','Project Stats (VM)','Biometric','pc','project_code_shown','Project Code','fix',false,'text'),
  ('pe_project_stats_vm','Project Stats (VM)','Biometric','vm','vm_name','VM Name','fix',false,'text'),
  ('pe_project_stats_vm','Project Stats (VM)','Biometric','state','state','State','fix',false,'text'),
  ('pe_project_stats_vm','Project Stats (VM)','Biometric','city','city','City','fix',false,'text'),
  ('pe_project_stats_vm','Project Stats (VM)','Biometric','vendor','vendor','Vendor','fix',false,'text'),
  ('pe_project_stats_vm','Project Stats (VM)','Biometric','vc','vendor_code','Vendor Code','fix',false,'text'),
  ('pe_project_stats_vm','Project Stats (VM)','Biometric','ch','ach_name_and_no','ACH Name & No','fix',false,'text'),
  ('pe_project_stats_vm','Project Stats (VM)','Biometric','maxC','max_centers','Max centers','fix',false,'numeric'),
  ('pe_project_stats_vm','Project Stats (VM)','Biometric','maxOp','max_opr_count','Max Opr Count','fix',false,'numeric'),
  ('pe_project_stats_vm','Project Stats (VM)','Biometric','tcAll','total_centers_all_day','Total Centers All Day','fix',false,'numeric'),
  ('pe_project_stats_vm','Project Stats (VM)','Biometric','toAll','total_opr_all_day','Total Opr All Day','fix',false,'numeric'),
  ('pe_project_stats_vm','Project Stats (VM)','Biometric','conf','manpower_confirmed','Manpower Confirmed','fix',false,'numeric'),
  ('pe_project_stats_vm','Project Stats (VM)','Biometric','cp','manpower_confirmed_pct','Manpower Confirmed %','calc',true,'numeric');
insert into public.pe_columns(tbl, sheet, service, k, col, label, kind, is_pct, typ) values
  ('pe_project_stats_vm','Project Stats (VM)','Biometric','aad','aadhaar_received','Aadhaar received','fix',false,'numeric'),
  ('pe_project_stats_vm','Project Stats (VM)','Biometric','ap','pct_aadhaar','% Aadhaar','calc',true,'numeric'),
  ('pe_project_stats_vm','Project Stats (VM)','Biometric','mock','mock_done','Mock done','fix',false,'numeric'),
  ('pe_project_stats_vm','Project Stats (VM)','Biometric','mp','pct_mock','% Mock','calc',true,'numeric'),
  ('pe_project_stats_vm','Project Stats (VM)','Biometric','dd','centers_dd_done_lt_op','Centers DD done < OP','input',false,'numeric'),
  ('pe_project_stats_vm','Project Stats (VM)','Biometric','prof','centers_profile_created','Centers profile created','input',false,'numeric'),
  ('pe_project_stats_vm','Project Stats (VM)','Biometric','tr','transactions_done_lt_op','Transactions done < OP','input',false,'numeric'),
  ('pe_project_stats_vm','Project Stats (VM)','Biometric','vrep','vm_reporting_pct','VM Reporting %','calc',true,'numeric'),
  ('pe_project_stats_vm','Project Stats (VM)','Biometric','pre','pre_exam_pct','PRE EXAM %','calc',true,'numeric'),
  ('pe_project_stats_vm','Project Stats (VM)','Biometric','csr','proper_csr_received','Proper CSR received','fix',false,'numeric'),
  ('pe_project_stats_vm','Project Stats (VM)','Biometric','mat','no_of_centers_matched','No. of centers matched','input',false,'numeric'),
  ('pe_project_stats_vm','Project Stats (VM)','Biometric','mrev','material_reverse_after_exam_pct','Material Reverse After Exam %','input',false,'numeric'),
  ('pe_project_stats_vm','Project Stats (VM)','Biometric','rate','rm_vendor_rating_pct','RM Vendor Rating %','input',false,'numeric'),
  ('pe_project_stats_vm','Project Stats (VM)','Biometric','post','post_exam_pct','POST EXAM %','calc',true,'numeric'),
  ('pe_project_stats_vm','Project Stats (VM)','Biometric','ach','ach_audit_pct','ACH Audit %','calc',true,'numeric'),
  ('pe_project_stats_vm','Project Stats (VM)','Biometric','tot','vm_total_marks','VM Total Marks','calc',true,'numeric'),
  ('pe_project_stats_vm','Project Stats (VM)','Biometric','rank','rank','Rank','calc',false,'numeric'),
  ('pe_project_stats_vm','Project Stats (VM)','Frisking','pc','project_code_shown','Project Code','fix',false,'text'),
  ('pe_project_stats_vm','Project Stats (VM)','Frisking','vm','vm_name','VM Name','fix',false,'text'),
  ('pe_project_stats_vm','Project Stats (VM)','Frisking','state','state','State','fix',false,'text'),
  ('pe_project_stats_vm','Project Stats (VM)','Frisking','city','city','City','fix',false,'text'),
  ('pe_project_stats_vm','Project Stats (VM)','Frisking','vendor','vendor','Vendor','fix',false,'text'),
  ('pe_project_stats_vm','Project Stats (VM)','Frisking','vc','vendor_code','Vendor Code','fix',false,'text'),
  ('pe_project_stats_vm','Project Stats (VM)','Frisking','ch','ach_name_and_no','ACH Name & No','fix',false,'text'),
  ('pe_project_stats_vm','Project Stats (VM)','Frisking','maxC','max_centers','Max centers','fix',false,'numeric'),
  ('pe_project_stats_vm','Project Stats (VM)','Frisking','maxOp','max_opr_count','Max Opr Count','fix',false,'numeric'),
  ('pe_project_stats_vm','Project Stats (VM)','Frisking','tcAll','total_centers_all_day','Total Centers All Day','fix',false,'numeric'),
  ('pe_project_stats_vm','Project Stats (VM)','Frisking','toAll','total_opr_all_day','Total Opr All Day','fix',false,'numeric'),
  ('pe_project_stats_vm','Project Stats (VM)','Frisking','conf','manpower_confirmed','Manpower Confirmed','fix',false,'numeric'),
  ('pe_project_stats_vm','Project Stats (VM)','Frisking','cp','manpower_confirmed_pct','Manpower Confirmed %','calc',true,'numeric'),
  ('pe_project_stats_vm','Project Stats (VM)','Frisking','aad','aadhaar_received','Aadhaar received','fix',false,'numeric'),
  ('pe_project_stats_vm','Project Stats (VM)','Frisking','ap','pct_aadhaar','% Aadhaar','calc',true,'numeric'),
  ('pe_project_stats_vm','Project Stats (VM)','Frisking','mock','mock_done','Mock done','fix',false,'numeric'),
  ('pe_project_stats_vm','Project Stats (VM)','Frisking','mp','pct_mock','% Mock','calc',true,'numeric'),
  ('pe_project_stats_vm','Project Stats (VM)','Frisking','vrep','vm_reporting_pct','VM Reporting %','calc',true,'numeric'),
  ('pe_project_stats_vm','Project Stats (VM)','Frisking','pre','pre_exam_pct','PRE EXAM %','calc',true,'numeric'),
  ('pe_project_stats_vm','Project Stats (VM)','Frisking','csr','proper_csr_received','Proper CSR received','fix',false,'numeric'),
  ('pe_project_stats_vm','Project Stats (VM)','Frisking','mrev','material_reverse_after_exam_pct','Material Reverse After Exam %','input',false,'numeric'),
  ('pe_project_stats_vm','Project Stats (VM)','Frisking','rate','rm_vendor_rating_pct','RM Vendor Rating %','input',false,'numeric'),
  ('pe_project_stats_vm','Project Stats (VM)','Frisking','post','post_exam_pct','POST EXAM %','calc',true,'numeric');
insert into public.pe_columns(tbl, sheet, service, k, col, label, kind, is_pct, typ) values
  ('pe_project_stats_vm','Project Stats (VM)','Frisking','ach','ach_audit_pct','ACH Audit %','calc',true,'numeric'),
  ('pe_project_stats_vm','Project Stats (VM)','Frisking','tot','vm_total_marks','VM Total Marks','calc',true,'numeric'),
  ('pe_project_stats_vm','Project Stats (VM)','Frisking','rank','rank','Rank','calc',false,'numeric'),
  ('pe_project_stats_vm','Project Stats (VM)','CSO','pc','project_code_shown','Project Code','fix',false,'text'),
  ('pe_project_stats_vm','Project Stats (VM)','CSO','vm','vm_name','VM Name','fix',false,'text'),
  ('pe_project_stats_vm','Project Stats (VM)','CSO','state','state','State','fix',false,'text'),
  ('pe_project_stats_vm','Project Stats (VM)','CSO','city','city','City','fix',false,'text'),
  ('pe_project_stats_vm','Project Stats (VM)','CSO','vendor','vendor','Vendor','fix',false,'text'),
  ('pe_project_stats_vm','Project Stats (VM)','CSO','vc','vendor_code','Vendor Code','fix',false,'text'),
  ('pe_project_stats_vm','Project Stats (VM)','CSO','ch','ach_name_and_no','ACH Name & No','fix',false,'text'),
  ('pe_project_stats_vm','Project Stats (VM)','CSO','maxC','max_centers','Max centers','fix',false,'numeric'),
  ('pe_project_stats_vm','Project Stats (VM)','CSO','maxOp','max_opr_count','Max Opr Count','fix',false,'numeric'),
  ('pe_project_stats_vm','Project Stats (VM)','CSO','tcAll','total_centers_all_day','Total Centers All Day','fix',false,'numeric'),
  ('pe_project_stats_vm','Project Stats (VM)','CSO','toAll','total_opr_all_day','Total Opr All Day','fix',false,'numeric'),
  ('pe_project_stats_vm','Project Stats (VM)','CSO','conf','manpower_confirmed','Manpower Confirmed','fix',false,'numeric'),
  ('pe_project_stats_vm','Project Stats (VM)','CSO','cp','manpower_confirmed_pct','Manpower Confirmed %','calc',true,'numeric'),
  ('pe_project_stats_vm','Project Stats (VM)','CSO','aad','aadhaar_received','Aadhaar received','fix',false,'numeric'),
  ('pe_project_stats_vm','Project Stats (VM)','CSO','ap','pct_aadhaar','% Aadhaar','calc',true,'numeric'),
  ('pe_project_stats_vm','Project Stats (VM)','CSO','mock','mock_done','Mock done','fix',false,'numeric'),
  ('pe_project_stats_vm','Project Stats (VM)','CSO','mp','pct_mock','% Mock','calc',true,'numeric'),
  ('pe_project_stats_vm','Project Stats (VM)','CSO','vrep','vm_reporting_pct','VM Reporting %','calc',true,'numeric'),
  ('pe_project_stats_vm','Project Stats (VM)','CSO','pre','pre_exam_pct','PRE EXAM %','calc',true,'numeric'),
  ('pe_project_stats_vm','Project Stats (VM)','CSO','csr','proper_csr_received','Proper CSR received','fix',false,'numeric'),
  ('pe_project_stats_vm','Project Stats (VM)','CSO','mrev','material_reverse_after_exam_pct','Material Reverse After Exam %','input',false,'numeric'),
  ('pe_project_stats_vm','Project Stats (VM)','CSO','rate','rm_vendor_rating_pct','RM Vendor Rating %','input',false,'numeric'),
  ('pe_project_stats_vm','Project Stats (VM)','CSO','post','post_exam_pct','POST EXAM %','calc',true,'numeric'),
  ('pe_project_stats_vm','Project Stats (VM)','CSO','ach','ach_audit_pct','ACH Audit %','calc',true,'numeric'),
  ('pe_project_stats_vm','Project Stats (VM)','CSO','tot','vm_total_marks','VM Total Marks','calc',true,'numeric'),
  ('pe_project_stats_vm','Project Stats (VM)','CSO','rank','rank','Rank','calc',false,'numeric'),
  ('pe_project_stats_am','Project Stats (AM)','Biometric','pc','project_code_shown','Project Code','fix',false,'text'),
  ('pe_project_stats_am','Project Stats (AM)','Biometric','rm','rm_name','RM Name','fix',false,'text'),
  ('pe_project_stats_am','Project Stats (AM)','Biometric','am','am_name','AM Name','fix',false,'text'),
  ('pe_project_stats_am','Project Stats (AM)','Biometric','amId','am_id','AM ID','fix',false,'text'),
  ('pe_project_stats_am','Project Stats (AM)','Biometric','maxC','max_centers','Max centers','fix',false,'numeric'),
  ('pe_project_stats_am','Project Stats (AM)','Biometric','maxOp','max_opr_count','Max Opr Count','fix',false,'numeric'),
  ('pe_project_stats_am','Project Stats (AM)','Biometric','tcAll','total_centers_all_day','Total Centers All Day','fix',false,'numeric'),
  ('pe_project_stats_am','Project Stats (AM)','Biometric','toAll','total_opr_all_day','Total Opr All Day','fix',false,'numeric'),
  ('pe_project_stats_am','Project Stats (AM)','Biometric','conf','manpower_confirmed','Manpower Confirmed','fix',false,'numeric'),
  ('pe_project_stats_am','Project Stats (AM)','Biometric','cp','manpower_confirmed_pct','Manpower Confirmed %','calc',true,'numeric'),
  ('pe_project_stats_am','Project Stats (AM)','Biometric','photo','op_photo_received','OP Photo Received','fix',false,'numeric');
insert into public.pe_columns(tbl, sheet, service, k, col, label, kind, is_pct, typ) values
  ('pe_project_stats_am','Project Stats (AM)','Biometric','php','op_photo_pct','OP Photo %','calc',true,'numeric'),
  ('pe_project_stats_am','Project Stats (AM)','Biometric','aad','aadhaar_received','Aadhaar received','fix',false,'numeric'),
  ('pe_project_stats_am','Project Stats (AM)','Biometric','ap','pct_aadhaar','% Aadhaar','calc',true,'numeric'),
  ('pe_project_stats_am','Project Stats (AM)','Biometric','mock','mock_done','Mock done','fix',false,'numeric'),
  ('pe_project_stats_am','Project Stats (AM)','Biometric','mp','pct_mock','% Mock','calc',true,'numeric'),
  ('pe_project_stats_am','Project Stats (AM)','Biometric','rep','am_reporting_pct','AM Reporting %','calc',true,'numeric'),
  ('pe_project_stats_am','Project Stats (AM)','Biometric','csr','proper_csr_received','Proper CSR received','fix',false,'numeric'),
  ('pe_project_stats_am','Project Stats (AM)','Biometric','csrp','pct_proper_csr','% proper CSR','calc',true,'numeric'),
  ('pe_project_stats_am','Project Stats (AM)','Biometric','marks','am_marks','AM Marks','calc',true,'numeric'),
  ('pe_project_stats_am','Project Stats (AM)','Biometric','rank','ranking','Ranking','calc',false,'numeric'),
  ('pe_project_stats_am','Project Stats (AM)','Frisking','pc','project_code_shown','Project Code','fix',false,'text'),
  ('pe_project_stats_am','Project Stats (AM)','Frisking','rm','rm_name','RM Name','fix',false,'text'),
  ('pe_project_stats_am','Project Stats (AM)','Frisking','am','am_name','AM Name','fix',false,'text'),
  ('pe_project_stats_am','Project Stats (AM)','Frisking','amId','am_id','AM ID','fix',false,'text'),
  ('pe_project_stats_am','Project Stats (AM)','Frisking','maxC','max_centers','Max centers','fix',false,'numeric'),
  ('pe_project_stats_am','Project Stats (AM)','Frisking','maxOp','max_opr_count','Max Opr Count','fix',false,'numeric'),
  ('pe_project_stats_am','Project Stats (AM)','Frisking','tcAll','total_centers_all_day','Total Centers All Day','fix',false,'numeric'),
  ('pe_project_stats_am','Project Stats (AM)','Frisking','toAll','total_opr_all_day','Total Opr All Day','fix',false,'numeric'),
  ('pe_project_stats_am','Project Stats (AM)','Frisking','conf','manpower_confirmed','Manpower Confirmed','fix',false,'numeric'),
  ('pe_project_stats_am','Project Stats (AM)','Frisking','cp','manpower_confirmed_pct','Manpower Confirmed %','calc',true,'numeric'),
  ('pe_project_stats_am','Project Stats (AM)','Frisking','aad','aadhaar_received','Aadhaar received','fix',false,'numeric'),
  ('pe_project_stats_am','Project Stats (AM)','Frisking','ap','pct_aadhaar','% Aadhaar','calc',true,'numeric'),
  ('pe_project_stats_am','Project Stats (AM)','Frisking','mock','mock_done','Mock done','fix',false,'numeric'),
  ('pe_project_stats_am','Project Stats (AM)','Frisking','mp','pct_mock','% Mock','calc',true,'numeric'),
  ('pe_project_stats_am','Project Stats (AM)','Frisking','rep','am_reporting_pct','AM Reporting %','calc',true,'numeric'),
  ('pe_project_stats_am','Project Stats (AM)','Frisking','csr','proper_csr_received','Proper CSR received','fix',false,'numeric'),
  ('pe_project_stats_am','Project Stats (AM)','Frisking','csrp','pct_proper_csr','% proper CSR','calc',true,'numeric'),
  ('pe_project_stats_am','Project Stats (AM)','Frisking','marks','am_marks','AM Marks','calc',true,'numeric'),
  ('pe_project_stats_am','Project Stats (AM)','Frisking','rank','ranking','Ranking','calc',false,'numeric'),
  ('pe_project_stats_am','Project Stats (AM)','CSO','pc','project_code_shown','Project Code','fix',false,'text'),
  ('pe_project_stats_am','Project Stats (AM)','CSO','rm','rm_name','RM Name','fix',false,'text'),
  ('pe_project_stats_am','Project Stats (AM)','CSO','am','am_name','AM Name','fix',false,'text'),
  ('pe_project_stats_am','Project Stats (AM)','CSO','amId','am_id','AM ID','fix',false,'text'),
  ('pe_project_stats_am','Project Stats (AM)','CSO','maxC','max_centers','Max centers','fix',false,'numeric'),
  ('pe_project_stats_am','Project Stats (AM)','CSO','maxOp','max_opr_count','Max Opr Count','fix',false,'numeric'),
  ('pe_project_stats_am','Project Stats (AM)','CSO','tcAll','total_centers_all_day','Total Centers All Day','fix',false,'numeric'),
  ('pe_project_stats_am','Project Stats (AM)','CSO','toAll','total_opr_all_day','Total Opr All Day','fix',false,'numeric'),
  ('pe_project_stats_am','Project Stats (AM)','CSO','conf','manpower_confirmed','Manpower Confirmed','fix',false,'numeric'),
  ('pe_project_stats_am','Project Stats (AM)','CSO','cp','manpower_confirmed_pct','Manpower Confirmed %','calc',true,'numeric'),
  ('pe_project_stats_am','Project Stats (AM)','CSO','aad','aadhaar_received','Aadhaar received','fix',false,'numeric');
insert into public.pe_columns(tbl, sheet, service, k, col, label, kind, is_pct, typ) values
  ('pe_project_stats_am','Project Stats (AM)','CSO','ap','pct_aadhaar','% Aadhaar','calc',true,'numeric'),
  ('pe_project_stats_am','Project Stats (AM)','CSO','mock','mock_done','Mock done','fix',false,'numeric'),
  ('pe_project_stats_am','Project Stats (AM)','CSO','mp','pct_mock','% Mock','calc',true,'numeric'),
  ('pe_project_stats_am','Project Stats (AM)','CSO','rep','am_reporting_pct','AM Reporting %','calc',true,'numeric'),
  ('pe_project_stats_am','Project Stats (AM)','CSO','marks','am_marks','AM Marks','calc',true,'numeric'),
  ('pe_project_stats_am','Project Stats (AM)','CSO','rank','ranking','Ranking','calc',false,'numeric'),
  ('pe_rating_by_pm','Rating by PM','Biometric','rm','rm_name','RM Name','fix',false,'text'),
  ('pe_rating_by_pm','Rating by PM','Biometric','tm','team_management_0_2','Team Management (0-2)','input',false,'numeric'),
  ('pe_rating_by_pm','Rating by PM','Biometric','pu','punctuality_0_2','Punctuality (0-2)','input',false,'numeric'),
  ('pe_rating_by_pm','Rating by PM','Biometric','ps','problem_solving_skill_0_2','Problem Solving Skill (0-2)','input',false,'numeric'),
  ('pe_rating_by_pm','Rating by PM','Biometric','vm','vendor_management_0_2','Vendor Management (0-2)','input',false,'numeric'),
  ('pe_rating_by_pm','Rating by PM','Biometric','pc','project_closure_0_2','Project Closure (0-2)','input',false,'numeric'),
  ('pe_rating_by_pm','Rating by PM','Biometric','tot','total_out_of_10','Total (out of 10)','calc',false,'numeric'),
  ('pe_rating_by_pm','Rating by PM','Frisking','rm','rm_name','RM Name','fix',false,'text'),
  ('pe_rating_by_pm','Rating by PM','Frisking','tm','team_management_0_2','Team Management (0-2)','input',false,'numeric'),
  ('pe_rating_by_pm','Rating by PM','Frisking','pu','punctuality_0_2','Punctuality (0-2)','input',false,'numeric'),
  ('pe_rating_by_pm','Rating by PM','Frisking','ps','problem_solving_skill_0_2','Problem Solving Skill (0-2)','input',false,'numeric'),
  ('pe_rating_by_pm','Rating by PM','Frisking','vm','vendor_management_0_2','Vendor Management (0-2)','input',false,'numeric'),
  ('pe_rating_by_pm','Rating by PM','Frisking','pc','project_closure_0_2','Project Closure (0-2)','input',false,'numeric'),
  ('pe_rating_by_pm','Rating by PM','Frisking','tot','total_out_of_10','Total (out of 10)','calc',false,'numeric'),
  ('pe_rating_by_pm','Rating by PM','CSO','rm','rm_name','RM Name','fix',false,'text'),
  ('pe_rating_by_pm','Rating by PM','CSO','tm','team_management_0_2','Team Management (0-2)','input',false,'numeric'),
  ('pe_rating_by_pm','Rating by PM','CSO','pu','punctuality_0_2','Punctuality (0-2)','input',false,'numeric'),
  ('pe_rating_by_pm','Rating by PM','CSO','ps','problem_solving_skill_0_2','Problem Solving Skill (0-2)','input',false,'numeric'),
  ('pe_rating_by_pm','Rating by PM','CSO','vm','vendor_management_0_2','Vendor Management (0-2)','input',false,'numeric'),
  ('pe_rating_by_pm','Rating by PM','CSO','pc','project_closure_0_2','Project Closure (0-2)','input',false,'numeric'),
  ('pe_rating_by_pm','Rating by PM','CSO','tot','total_out_of_10','Total (out of 10)','calc',false,'numeric'),
  ('pe_final_dashboard_rm','Final Dashboard','Biometric','pc','project_code_shown','Project Code','fix',false,'text'),
  ('pe_final_dashboard_rm','Final Dashboard','Biometric','rm','rm_name','RM Name','fix',false,'text'),
  ('pe_final_dashboard_rm','Final Dashboard','Biometric','a','ach_audit_pct','ACH Audit %','calc',true,'numeric'),
  ('pe_final_dashboard_rm','Final Dashboard','Biometric','am','ach_audit_25','ACH Audit (25)','calc',false,'numeric'),
  ('pe_final_dashboard_rm','Final Dashboard','Biometric','m','rm_and_am_audit_pct','RM & AM Audit %','calc',true,'numeric'),
  ('pe_final_dashboard_rm','Final Dashboard','Biometric','mm','rm_and_am_audit_25','RM & AM Audit (25)','calc',false,'numeric'),
  ('pe_final_dashboard_rm','Final Dashboard','Biometric','s','project_stats_pct','Project Stats %','calc',true,'numeric'),
  ('pe_final_dashboard_rm','Final Dashboard','Biometric','sm2','project_stats_40','Project Stats (40)','calc',false,'numeric'),
  ('pe_final_dashboard_rm','Final Dashboard','Biometric','r','rating_by_pm_10','Rating by PM (10)','calc',false,'numeric'),
  ('pe_final_dashboard_rm','Final Dashboard','Biometric','tot','total_100','Total (100)','calc',false,'numeric'),
  ('pe_final_dashboard_rm','Final Dashboard','Biometric','rank','ranking','Ranking','calc',false,'numeric'),
  ('pe_final_dashboard_rm','Final Dashboard','Biometric','tc','total_centers','Total Centers','fix',false,'numeric'),
  ('pe_final_dashboard_rm','Final Dashboard','Frisking','pc','project_code_shown','Project Code','fix',false,'text');
insert into public.pe_columns(tbl, sheet, service, k, col, label, kind, is_pct, typ) values
  ('pe_final_dashboard_rm','Final Dashboard','Frisking','rm','rm_name','RM Name','fix',false,'text'),
  ('pe_final_dashboard_rm','Final Dashboard','Frisking','a','ach_audit_pct','ACH Audit %','calc',true,'numeric'),
  ('pe_final_dashboard_rm','Final Dashboard','Frisking','am','ach_audit_25','ACH Audit (25)','calc',false,'numeric'),
  ('pe_final_dashboard_rm','Final Dashboard','Frisking','m','rm_and_am_audit_pct','RM & AM Audit %','calc',true,'numeric'),
  ('pe_final_dashboard_rm','Final Dashboard','Frisking','mm','rm_and_am_audit_25','RM & AM Audit (25)','calc',false,'numeric'),
  ('pe_final_dashboard_rm','Final Dashboard','Frisking','s','project_stats_pct','Project Stats %','calc',true,'numeric'),
  ('pe_final_dashboard_rm','Final Dashboard','Frisking','sm2','project_stats_40','Project Stats (40)','calc',false,'numeric'),
  ('pe_final_dashboard_rm','Final Dashboard','Frisking','r','rating_by_pm_10','Rating by PM (10)','calc',false,'numeric'),
  ('pe_final_dashboard_rm','Final Dashboard','Frisking','tot','total_100','Total (100)','calc',false,'numeric'),
  ('pe_final_dashboard_rm','Final Dashboard','Frisking','rank','ranking','Ranking','calc',false,'numeric'),
  ('pe_final_dashboard_rm','Final Dashboard','Frisking','tc','total_centers','Total Centers','fix',false,'numeric'),
  ('pe_final_dashboard_rm','Final Dashboard','CSO','pc','project_code_shown','Project Code','fix',false,'text'),
  ('pe_final_dashboard_rm','Final Dashboard','CSO','rm','rm_name','RM Name','fix',false,'text'),
  ('pe_final_dashboard_rm','Final Dashboard','CSO','a','ach_audit_pct','ACH Audit %','calc',true,'numeric'),
  ('pe_final_dashboard_rm','Final Dashboard','CSO','am','ach_audit_25','ACH Audit (25)','calc',false,'numeric'),
  ('pe_final_dashboard_rm','Final Dashboard','CSO','m','rm_and_am_audit_pct','RM & AM Audit %','calc',true,'numeric'),
  ('pe_final_dashboard_rm','Final Dashboard','CSO','mm','rm_and_am_audit_25','RM & AM Audit (25)','calc',false,'numeric'),
  ('pe_final_dashboard_rm','Final Dashboard','CSO','s','project_stats_pct','Project Stats %','calc',true,'numeric'),
  ('pe_final_dashboard_rm','Final Dashboard','CSO','sm2','project_stats_40','Project Stats (40)','calc',false,'numeric'),
  ('pe_final_dashboard_rm','Final Dashboard','CSO','r','rating_by_pm_10','Rating by PM (10)','calc',false,'numeric'),
  ('pe_final_dashboard_rm','Final Dashboard','CSO','tot','total_100','Total (100)','calc',false,'numeric'),
  ('pe_final_dashboard_rm','Final Dashboard','CSO','rank','ranking','Ranking','calc',false,'numeric'),
  ('pe_final_dashboard_rm','Final Dashboard','CSO','tc','total_centers','Total Centers','fix',false,'numeric'),
  ('pe_vendor_score','Vendor Score','Biometric','pc','project_name','Project Name','fix',false,'text'),
  ('pe_vendor_score','Vendor Score','Biometric','zm','zm','ZM','fix',false,'text'),
  ('pe_vendor_score','Vendor Score','Biometric','vc','vendor_code','Vendor Code','fix',false,'text'),
  ('pe_vendor_score','Vendor Score','Biometric','vendor','vendor_name','Vendor Name','fix',false,'text'),
  ('pe_vendor_score','Vendor Score','Biometric','state','state','State','fix',false,'text'),
  ('pe_vendor_score','Vendor Score','Biometric','city','city','City','fix',false,'text'),
  ('pe_vendor_score','Vendor Score','Biometric','tc','total_centers','Total centers','fix',false,'numeric'),
  ('pe_vendor_score','Vendor Score','Biometric','mp','manpower_count','Manpower count','fix',false,'numeric'),
  ('pe_vendor_score','Vendor Score','Biometric','prem','pre_exam_marks_25','PRE EXAM MARKS (25)','calc',false,'numeric'),
  ('pe_vendor_score','Vendor Score','Biometric','prep','pre_exam_pct','PRE EXAM %','calc',true,'numeric'),
  ('pe_vendor_score','Vendor Score','Biometric','postm','post_exam_marks_40','POST EXAM MARKS (40)','calc',false,'numeric'),
  ('pe_vendor_score','Vendor Score','Biometric','postp','post_exam_pct','POST EXAM %','calc',true,'numeric'),
  ('pe_vendor_score','Vendor Score','Biometric','achm','ach_audit_marks_25','ACH AUDIT MARKS (25)','calc',false,'numeric'),
  ('pe_vendor_score','Vendor Score','Biometric','achp','ach_audit_pct','ACH AUDIT %','calc',true,'numeric'),
  ('pe_vendor_score','Vendor Score','Biometric','rrm','ratings_by_rm_10','Ratings by RM (10)','calc',false,'numeric'),
  ('pe_vendor_score','Vendor Score','Biometric','rrp','ratings_by_rm_pct','Ratings by RM %','calc',true,'numeric'),
  ('pe_vendor_score','Vendor Score','Biometric','tot','final_score_100','Final Score (100)','calc',false,'numeric');
insert into public.pe_columns(tbl, sheet, service, k, col, label, kind, is_pct, typ) values
  ('pe_vendor_score','Vendor Score','Frisking','pc','project_name','Project Name','fix',false,'text'),
  ('pe_vendor_score','Vendor Score','Frisking','zm','zm','ZM','fix',false,'text'),
  ('pe_vendor_score','Vendor Score','Frisking','vc','vendor_code','Vendor Code','fix',false,'text'),
  ('pe_vendor_score','Vendor Score','Frisking','vendor','vendor_name','Vendor Name','fix',false,'text'),
  ('pe_vendor_score','Vendor Score','Frisking','state','state','State','fix',false,'text'),
  ('pe_vendor_score','Vendor Score','Frisking','city','city','City','fix',false,'text'),
  ('pe_vendor_score','Vendor Score','Frisking','tc','total_centers','Total centers','fix',false,'numeric'),
  ('pe_vendor_score','Vendor Score','Frisking','mp','manpower_count','Manpower count','fix',false,'numeric'),
  ('pe_vendor_score','Vendor Score','Frisking','prem','pre_exam_marks_25','PRE EXAM MARKS (25)','calc',false,'numeric'),
  ('pe_vendor_score','Vendor Score','Frisking','prep','pre_exam_pct','PRE EXAM %','calc',true,'numeric'),
  ('pe_vendor_score','Vendor Score','Frisking','postm','post_exam_marks_40','POST EXAM MARKS (40)','calc',false,'numeric'),
  ('pe_vendor_score','Vendor Score','Frisking','postp','post_exam_pct','POST EXAM %','calc',true,'numeric'),
  ('pe_vendor_score','Vendor Score','Frisking','achm','ach_audit_marks_25','ACH AUDIT MARKS (25)','calc',false,'numeric'),
  ('pe_vendor_score','Vendor Score','Frisking','achp','ach_audit_pct','ACH AUDIT %','calc',true,'numeric'),
  ('pe_vendor_score','Vendor Score','Frisking','rrm','ratings_by_rm_10','Ratings by RM (10)','calc',false,'numeric'),
  ('pe_vendor_score','Vendor Score','Frisking','rrp','ratings_by_rm_pct','Ratings by RM %','calc',true,'numeric'),
  ('pe_vendor_score','Vendor Score','Frisking','tot','final_score_100','Final Score (100)','calc',false,'numeric'),
  ('pe_vendor_score','Vendor Score','CSO','pc','project_name','Project Name','fix',false,'text'),
  ('pe_vendor_score','Vendor Score','CSO','zm','zm','ZM','fix',false,'text'),
  ('pe_vendor_score','Vendor Score','CSO','vc','vendor_code','Vendor Code','fix',false,'text'),
  ('pe_vendor_score','Vendor Score','CSO','vendor','vendor_name','Vendor Name','fix',false,'text'),
  ('pe_vendor_score','Vendor Score','CSO','state','state','State','fix',false,'text'),
  ('pe_vendor_score','Vendor Score','CSO','city','city','City','fix',false,'text'),
  ('pe_vendor_score','Vendor Score','CSO','tc','total_centers','Total centers','fix',false,'numeric'),
  ('pe_vendor_score','Vendor Score','CSO','mp','manpower_count','Manpower count','fix',false,'numeric'),
  ('pe_vendor_score','Vendor Score','CSO','prem','pre_exam_marks_25','PRE EXAM MARKS (25)','calc',false,'numeric'),
  ('pe_vendor_score','Vendor Score','CSO','prep','pre_exam_pct','PRE EXAM %','calc',true,'numeric'),
  ('pe_vendor_score','Vendor Score','CSO','postm','post_exam_marks_40','POST EXAM MARKS (40)','calc',false,'numeric'),
  ('pe_vendor_score','Vendor Score','CSO','postp','post_exam_pct','POST EXAM %','calc',true,'numeric'),
  ('pe_vendor_score','Vendor Score','CSO','achm','ach_audit_marks_25','ACH AUDIT MARKS (25)','calc',false,'numeric'),
  ('pe_vendor_score','Vendor Score','CSO','achp','ach_audit_pct','ACH AUDIT %','calc',true,'numeric'),
  ('pe_vendor_score','Vendor Score','CSO','rrm','ratings_by_rm_10','Ratings by RM (10)','calc',false,'numeric'),
  ('pe_vendor_score','Vendor Score','CSO','rrp','ratings_by_rm_pct','Ratings by RM %','calc',true,'numeric'),
  ('pe_vendor_score','Vendor Score','CSO','tot','final_score_100','Final Score (100)','calc',false,'numeric'),
  ('pe_vm_score','VM Score','Biometric','pc','project_name','Project Name','fix',false,'text'),
  ('pe_vm_score','VM Score','Biometric','vm','vm_name','VM Name','fix',false,'text'),
  ('pe_vm_score','VM Score','Biometric','zm','zm','ZM','fix',false,'text'),
  ('pe_vm_score','VM Score','Biometric','tc','total_centers','Total centers','fix',false,'numeric'),
  ('pe_vm_score','VM Score','Biometric','mp','manpower_count','Manpower count','fix',false,'numeric'),
  ('pe_vm_score','VM Score','Biometric','prep','pre_exam_pct','PRE EXAM %','calc',true,'numeric');
insert into public.pe_columns(tbl, sheet, service, k, col, label, kind, is_pct, typ) values
  ('pe_vm_score','VM Score','Biometric','prem','pre_exam_marks_25','PRE EXAM MARKS (25)','calc',false,'numeric'),
  ('pe_vm_score','VM Score','Biometric','postp','post_exam_pct','POST EXAM %','calc',true,'numeric'),
  ('pe_vm_score','VM Score','Biometric','postm','post_exam_marks_25','POST EXAM MARKS (25)','calc',false,'numeric'),
  ('pe_vm_score','VM Score','Biometric','cl','project_closure_pct','Project Closure %','input',false,'numeric'),
  ('pe_vm_score','VM Score','Biometric','clm','project_closure_marks_40','Project Closure Marks (40)','calc',false,'numeric'),
  ('pe_vm_score','VM Score','Biometric','pm','pm_marks_out_of_10','PM Marks (out of 10)','input',false,'numeric'),
  ('pe_vm_score','VM Score','Biometric','tot','final_marks_100','Final Marks (100)','calc',false,'numeric'),
  ('pe_vm_score','VM Score','Biometric','totp','final_pct','Final %','calc',true,'numeric'),
  ('pe_vm_score','VM Score','Frisking','pc','project_name','Project Name','fix',false,'text'),
  ('pe_vm_score','VM Score','Frisking','vm','vm_name','VM Name','fix',false,'text'),
  ('pe_vm_score','VM Score','Frisking','zm','zm','ZM','fix',false,'text'),
  ('pe_vm_score','VM Score','Frisking','tc','total_centers','Total centers','fix',false,'numeric'),
  ('pe_vm_score','VM Score','Frisking','mp','manpower_count','Manpower count','fix',false,'numeric'),
  ('pe_vm_score','VM Score','Frisking','prep','pre_exam_pct','PRE EXAM %','calc',true,'numeric'),
  ('pe_vm_score','VM Score','Frisking','prem','pre_exam_marks_25','PRE EXAM MARKS (25)','calc',false,'numeric'),
  ('pe_vm_score','VM Score','Frisking','postp','post_exam_pct','POST EXAM %','calc',true,'numeric'),
  ('pe_vm_score','VM Score','Frisking','postm','post_exam_marks_25','POST EXAM MARKS (25)','calc',false,'numeric'),
  ('pe_vm_score','VM Score','Frisking','cl','project_closure_pct','Project Closure %','input',false,'numeric'),
  ('pe_vm_score','VM Score','Frisking','clm','project_closure_marks_40','Project Closure Marks (40)','calc',false,'numeric'),
  ('pe_vm_score','VM Score','Frisking','pm','pm_marks_out_of_10','PM Marks (out of 10)','input',false,'numeric'),
  ('pe_vm_score','VM Score','Frisking','tot','final_marks_100','Final Marks (100)','calc',false,'numeric'),
  ('pe_vm_score','VM Score','Frisking','totp','final_pct','Final %','calc',true,'numeric'),
  ('pe_vm_score','VM Score','CSO','pc','project_name','Project Name','fix',false,'text'),
  ('pe_vm_score','VM Score','CSO','vm','vm_name','VM Name','fix',false,'text'),
  ('pe_vm_score','VM Score','CSO','zm','zm','ZM','fix',false,'text'),
  ('pe_vm_score','VM Score','CSO','tc','total_centers','Total centers','fix',false,'numeric'),
  ('pe_vm_score','VM Score','CSO','mp','manpower_count','Manpower count','fix',false,'numeric'),
  ('pe_vm_score','VM Score','CSO','prep','pre_exam_pct','PRE EXAM %','calc',true,'numeric'),
  ('pe_vm_score','VM Score','CSO','prem','pre_exam_marks_25','PRE EXAM MARKS (25)','calc',false,'numeric'),
  ('pe_vm_score','VM Score','CSO','postp','post_exam_pct','POST EXAM %','calc',true,'numeric'),
  ('pe_vm_score','VM Score','CSO','postm','post_exam_marks_25','POST EXAM MARKS (25)','calc',false,'numeric'),
  ('pe_vm_score','VM Score','CSO','cl','project_closure_pct','Project Closure %','input',false,'numeric'),
  ('pe_vm_score','VM Score','CSO','clm','project_closure_marks_40','Project Closure Marks (40)','calc',false,'numeric'),
  ('pe_vm_score','VM Score','CSO','pm','pm_marks_out_of_10','PM Marks (out of 10)','input',false,'numeric'),
  ('pe_vm_score','VM Score','CSO','tot','final_marks_100','Final Marks (100)','calc',false,'numeric'),
  ('pe_vm_score','VM Score','CSO','totp','final_pct','Final %','calc',true,'numeric'),
  ('pe_am_score','AM Score','Biometric','pc','project_code_shown','Project Code','fix',false,'text'),
  ('pe_am_score','AM Score','Biometric','rm','rm_name','RM Name','fix',false,'text'),
  ('pe_am_score','AM Score','Biometric','am','am_name','AM Name','fix',false,'text'),
  ('pe_am_score','AM Score','Biometric','amId','am_id','AM ID','fix',false,'text');
insert into public.pe_columns(tbl, sheet, service, k, col, label, kind, is_pct, typ) values
  ('pe_am_score','AM Score','Biometric','maxC','total_centers','Total centers','fix',false,'numeric'),
  ('pe_am_score','AM Score','Biometric','maxOp','manpower_count','Manpower count','fix',false,'numeric'),
  ('pe_am_score','AM Score','Biometric','au','rm_and_am_audit_pct','RM & AM Audit %','calc',true,'numeric'),
  ('pe_am_score','AM Score','Biometric','ms','project_stats_pct','Project Stats %','calc',true,'numeric'),
  ('pe_am_score','AM Score','Biometric','aum','rm_and_am_audit_30','RM & AM Audit (30)','calc',false,'numeric'),
  ('pe_am_score','AM Score','Biometric','msm','project_stats_70','Project Stats (70)','calc',false,'numeric'),
  ('pe_am_score','AM Score','Biometric','fin','final_score_100','Final Score (100)','calc',false,'numeric'),
  ('pe_am_score','AM Score','Biometric','ass','am_assessment_pct','AM Assessment %','input',false,'numeric'),
  ('pe_am_score','AM Score','Biometric','ld','l_and_d_score','L&D Score','input',false,'numeric'),
  ('pe_am_score','AM Score','Biometric','tr','trainer','Trainer','input',false,'text'),
  ('pe_am_score','AM Score','Frisking','pc','project_code_shown','Project Code','fix',false,'text'),
  ('pe_am_score','AM Score','Frisking','rm','rm_name','RM Name','fix',false,'text'),
  ('pe_am_score','AM Score','Frisking','am','am_name','AM Name','fix',false,'text'),
  ('pe_am_score','AM Score','Frisking','amId','am_id','AM ID','fix',false,'text'),
  ('pe_am_score','AM Score','Frisking','maxC','total_centers','Total centers','fix',false,'numeric'),
  ('pe_am_score','AM Score','Frisking','maxOp','manpower_count','Manpower count','fix',false,'numeric'),
  ('pe_am_score','AM Score','Frisking','au','rm_and_am_audit_pct','RM & AM Audit %','calc',true,'numeric'),
  ('pe_am_score','AM Score','Frisking','ms','project_stats_pct','Project Stats %','calc',true,'numeric'),
  ('pe_am_score','AM Score','Frisking','aum','rm_and_am_audit_30','RM & AM Audit (30)','calc',false,'numeric'),
  ('pe_am_score','AM Score','Frisking','msm','project_stats_70','Project Stats (70)','calc',false,'numeric'),
  ('pe_am_score','AM Score','Frisking','fin','final_score_100','Final Score (100)','calc',false,'numeric'),
  ('pe_am_score','AM Score','Frisking','ass','am_assessment_pct','AM Assessment %','input',false,'numeric'),
  ('pe_am_score','AM Score','Frisking','ld','l_and_d_score','L&D Score','input',false,'numeric'),
  ('pe_am_score','AM Score','Frisking','tr','trainer','Trainer','input',false,'text'),
  ('pe_am_score','AM Score','CSO','pc','project_code_shown','Project Code','fix',false,'text'),
  ('pe_am_score','AM Score','CSO','rm','rm_name','RM Name','fix',false,'text'),
  ('pe_am_score','AM Score','CSO','am','am_name','AM Name','fix',false,'text'),
  ('pe_am_score','AM Score','CSO','amId','am_id','AM ID','fix',false,'text'),
  ('pe_am_score','AM Score','CSO','maxC','total_centers','Total centers','fix',false,'numeric'),
  ('pe_am_score','AM Score','CSO','maxOp','manpower_count','Manpower count','fix',false,'numeric'),
  ('pe_am_score','AM Score','CSO','au','rm_and_am_audit_pct','RM & AM Audit %','calc',true,'numeric'),
  ('pe_am_score','AM Score','CSO','ms','project_stats_pct','Project Stats %','calc',true,'numeric'),
  ('pe_am_score','AM Score','CSO','aum','rm_and_am_audit_30','RM & AM Audit (30)','calc',false,'numeric'),
  ('pe_am_score','AM Score','CSO','msm','project_stats_70','Project Stats (70)','calc',false,'numeric'),
  ('pe_am_score','AM Score','CSO','fin','final_score_100','Final Score (100)','calc',false,'numeric'),
  ('pe_am_score','AM Score','CSO','ass','am_assessment_pct','AM Assessment %','input',false,'numeric'),
  ('pe_am_score','AM Score','CSO','ld','l_and_d_score','L&D Score','input',false,'numeric'),
  ('pe_am_score','AM Score','CSO','tr','trainer','Trainer','input',false,'text'),
  ('pe_pm_score','PM Score','Biometric','pc','project_code_shown','Project Code','fix',false,'text'),
  ('pe_pm_score','PM Score','Biometric','svc','service_shown','Service','fix',false,'text');
insert into public.pe_columns(tbl, sheet, service, k, col, label, kind, is_pct, typ) values
  ('pe_pm_score','PM Score','Biometric','pm','pm_name','PM Name','fix',false,'text'),
  ('pe_pm_score','PM Score','Biometric','tc','total_centers','Total Centers','fix',false,'numeric'),
  ('pe_pm_score','PM Score','Biometric','a0','dimension_check_3','Dimension check (3)','input',false,'text'),
  ('pe_pm_score','PM Score','Biometric','a1','material_requirement_confirmed_to_scm_3','Material requirement confirmed to SCM (3)','input',false,'text'),
  ('pe_pm_score','PM Score','Biometric','a2','it_asset_request_3','IT asset request (3)','input',false,'text'),
  ('pe_pm_score','PM Score','Biometric','a3','sow_shared_with_rms_3','SOW shared with RMs (3)','input',false,'text'),
  ('pe_pm_score','PM Score','Biometric','a4','training_videos_shared_3','Training videos shared (3)','input',false,'text'),
  ('pe_pm_score','PM Score','Biometric','a5','informed_rm_for_csr_hard_copies_3','Informed RM for CSR hard copies (3)','input',false,'text'),
  ('pe_pm_score','PM Score','Biometric','a6','mock_day_csr_3','Mock day CSR (3)','input',false,'text'),
  ('pe_pm_score','PM Score','Biometric','a7','exam_day_csr_3','Exam day CSR (3)','input',false,'text'),
  ('pe_pm_score','PM Score','Biometric','a8','list_shared_with_delivery_3','List shared with Delivery (3)','input',false,'text'),
  ('pe_pm_score','PM Score','Biometric','a9','hotel_booking_before_4_pm_3','Hotel booking before 4 PM (3)','input',false,'text'),
  ('pe_pm_score','PM Score','Biometric','tech','tech_audit_out_of_10','Tech Audit (out of 10)','input',false,'numeric'),
  ('pe_pm_score','PM Score','Biometric','vcm','vendor_coordination_and_management_pct','Vendor Coordination & Management %','input',false,'numeric'),
  ('pe_pm_score','PM Score','Biometric','pre','pre_exam_45','Pre Exam (45)','calc',false,'numeric'),
  ('pe_pm_score','PM Score','Biometric','rmavg','rm_project_stats_average','RM Project Stats average','calc',true,'numeric'),
  ('pe_pm_score','PM Score','Biometric','escp','client_escalations_closed_pct','Client escalations closed %','calc',true,'numeric'),
  ('pe_pm_score','PM Score','Biometric','rmp','rm_performance_25','RM Performance (25)','calc',false,'numeric'),
  ('pe_pm_score','PM Score','Biometric','b0','google_sheet_rm_am_checklist_verified_5','Google sheet, RM / AM checklist verified (5)','input',false,'text'),
  ('pe_pm_score','PM Score','Biometric','b1','punctuality_5','Punctuality (5)','input',false,'text'),
  ('pe_pm_score','PM Score','Biometric','b2','selfies_5','Selfies (5)','input',false,'text'),
  ('pe_pm_score','PM Score','Biometric','b3','csr_soft_copies_5','CSR (soft copies) (5)','input',false,'text'),
  ('pe_pm_score','PM Score','Biometric','b4','csr_hard_copies_5','CSR (hard copies) (5)','input',false,'text'),
  ('pe_pm_score','PM Score','Biometric','b5','feedback_to_low_performer_rms_5','Feedback to low performer RMs (5)','input',false,'text'),
  ('pe_pm_score','PM Score','Biometric','post','post_exam_30','Post Exam (30)','calc',false,'numeric'),
  ('pe_pm_score','PM Score','Biometric','tot','total_100','Total (100)','calc',false,'numeric'),
  ('pe_pm_score','PM Score','Frisking','pc','project_code_shown','Project Code','fix',false,'text'),
  ('pe_pm_score','PM Score','Frisking','svc','service_shown','Service','fix',false,'text'),
  ('pe_pm_score','PM Score','Frisking','pm','pm_name','PM Name','fix',false,'text'),
  ('pe_pm_score','PM Score','Frisking','tc','total_centers','Total Centers','fix',false,'numeric'),
  ('pe_pm_score','PM Score','Frisking','a0','dimension_check_3','Dimension check (3)','input',false,'text'),
  ('pe_pm_score','PM Score','Frisking','a1','material_requirement_confirmed_to_scm_3','Material requirement confirmed to SCM (3)','input',false,'text'),
  ('pe_pm_score','PM Score','Frisking','a2','it_asset_request_3','IT asset request (3)','input',false,'text'),
  ('pe_pm_score','PM Score','Frisking','a3','sow_shared_with_rms_3','SOW shared with RMs (3)','input',false,'text'),
  ('pe_pm_score','PM Score','Frisking','a4','training_videos_shared_3','Training videos shared (3)','input',false,'text'),
  ('pe_pm_score','PM Score','Frisking','a5','informed_rm_for_csr_hard_copies_3','Informed RM for CSR hard copies (3)','input',false,'text'),
  ('pe_pm_score','PM Score','Frisking','a6','mock_day_csr_3','Mock day CSR (3)','input',false,'text'),
  ('pe_pm_score','PM Score','Frisking','a7','exam_day_csr_3','Exam day CSR (3)','input',false,'text'),
  ('pe_pm_score','PM Score','Frisking','a8','list_shared_with_delivery_3','List shared with Delivery (3)','input',false,'text'),
  ('pe_pm_score','PM Score','Frisking','a9','hotel_booking_before_4_pm_3','Hotel booking before 4 PM (3)','input',false,'text');
insert into public.pe_columns(tbl, sheet, service, k, col, label, kind, is_pct, typ) values
  ('pe_pm_score','PM Score','Frisking','tech','tech_audit_out_of_10','Tech Audit (out of 10)','input',false,'numeric'),
  ('pe_pm_score','PM Score','Frisking','vcm','vendor_coordination_and_management_pct','Vendor Coordination & Management %','input',false,'numeric'),
  ('pe_pm_score','PM Score','Frisking','pre','pre_exam_45','Pre Exam (45)','calc',false,'numeric'),
  ('pe_pm_score','PM Score','Frisking','rmavg','rm_project_stats_average','RM Project Stats average','calc',true,'numeric'),
  ('pe_pm_score','PM Score','Frisking','escp','client_escalations_closed_pct','Client escalations closed %','calc',true,'numeric'),
  ('pe_pm_score','PM Score','Frisking','rmp','rm_performance_25','RM Performance (25)','calc',false,'numeric'),
  ('pe_pm_score','PM Score','Frisking','b0','google_sheet_rm_am_checklist_verified_5','Google sheet, RM / AM checklist verified (5)','input',false,'text'),
  ('pe_pm_score','PM Score','Frisking','b1','punctuality_5','Punctuality (5)','input',false,'text'),
  ('pe_pm_score','PM Score','Frisking','b2','selfies_5','Selfies (5)','input',false,'text'),
  ('pe_pm_score','PM Score','Frisking','b3','csr_soft_copies_5','CSR (soft copies) (5)','input',false,'text'),
  ('pe_pm_score','PM Score','Frisking','b4','csr_hard_copies_5','CSR (hard copies) (5)','input',false,'text'),
  ('pe_pm_score','PM Score','Frisking','b5','feedback_to_low_performer_rms_5','Feedback to low performer RMs (5)','input',false,'text'),
  ('pe_pm_score','PM Score','Frisking','post','post_exam_30','Post Exam (30)','calc',false,'numeric'),
  ('pe_pm_score','PM Score','Frisking','tot','total_100','Total (100)','calc',false,'numeric'),
  ('pe_pm_score','PM Score','CSO','pc','project_code_shown','Project Code','fix',false,'text'),
  ('pe_pm_score','PM Score','CSO','svc','service_shown','Service','fix',false,'text'),
  ('pe_pm_score','PM Score','CSO','pm','pm_name','PM Name','fix',false,'text'),
  ('pe_pm_score','PM Score','CSO','tc','total_centers','Total Centers','fix',false,'numeric'),
  ('pe_pm_score','PM Score','CSO','a0','dimension_check_3','Dimension check (3)','input',false,'text'),
  ('pe_pm_score','PM Score','CSO','a1','material_requirement_confirmed_to_scm_3','Material requirement confirmed to SCM (3)','input',false,'text'),
  ('pe_pm_score','PM Score','CSO','a2','it_asset_request_3','IT asset request (3)','input',false,'text'),
  ('pe_pm_score','PM Score','CSO','a3','sow_shared_with_rms_3','SOW shared with RMs (3)','input',false,'text'),
  ('pe_pm_score','PM Score','CSO','a4','training_videos_shared_3','Training videos shared (3)','input',false,'text'),
  ('pe_pm_score','PM Score','CSO','a5','informed_rm_for_csr_hard_copies_3','Informed RM for CSR hard copies (3)','input',false,'text'),
  ('pe_pm_score','PM Score','CSO','a6','mock_day_csr_3','Mock day CSR (3)','input',false,'text'),
  ('pe_pm_score','PM Score','CSO','a7','exam_day_csr_3','Exam day CSR (3)','input',false,'text'),
  ('pe_pm_score','PM Score','CSO','a8','list_shared_with_delivery_3','List shared with Delivery (3)','input',false,'text'),
  ('pe_pm_score','PM Score','CSO','a9','hotel_booking_before_4_pm_3','Hotel booking before 4 PM (3)','input',false,'text'),
  ('pe_pm_score','PM Score','CSO','tech','tech_audit_out_of_10','Tech Audit (out of 10)','input',false,'numeric'),
  ('pe_pm_score','PM Score','CSO','vcm','vendor_coordination_and_management_pct','Vendor Coordination & Management %','input',false,'numeric'),
  ('pe_pm_score','PM Score','CSO','pre','pre_exam_45','Pre Exam (45)','calc',false,'numeric'),
  ('pe_pm_score','PM Score','CSO','rmavg','rm_project_stats_average','RM Project Stats average','calc',true,'numeric'),
  ('pe_pm_score','PM Score','CSO','escp','client_escalations_closed_pct','Client escalations closed %','calc',true,'numeric'),
  ('pe_pm_score','PM Score','CSO','rmp','rm_performance_25','RM Performance (25)','calc',false,'numeric'),
  ('pe_pm_score','PM Score','CSO','b0','google_sheet_rm_am_checklist_verified_5','Google sheet, RM / AM checklist verified (5)','input',false,'text'),
  ('pe_pm_score','PM Score','CSO','b1','punctuality_5','Punctuality (5)','input',false,'text'),
  ('pe_pm_score','PM Score','CSO','b2','selfies_5','Selfies (5)','input',false,'text'),
  ('pe_pm_score','PM Score','CSO','b3','csr_soft_copies_5','CSR (soft copies) (5)','input',false,'text'),
  ('pe_pm_score','PM Score','CSO','b4','csr_hard_copies_5','CSR (hard copies) (5)','input',false,'text'),
  ('pe_pm_score','PM Score','CSO','b5','feedback_to_low_performer_rms_5','Feedback to low performer RMs (5)','input',false,'text');
insert into public.pe_columns(tbl, sheet, service, k, col, label, kind, is_pct, typ) values
  ('pe_pm_score','PM Score','CSO','post','post_exam_30','Post Exam (30)','calc',false,'numeric'),
  ('pe_pm_score','PM Score','CSO','tot','total_100','Total (100)','calc',false,'numeric'),
  ('pe_escalations','Escalations','Biometric','date','date_of_escalation','Date of Escalation','input',false,'date'),
  ('pe_escalations','Escalations','Biometric','cc','center_code','Center Code','input',false,'text'),
  ('pe_escalations','Escalations','Biometric','cn','center_name','Center Name','calc',false,'text'),
  ('pe_escalations','Escalations','Biometric','city','city','City','calc',false,'text'),
  ('pe_escalations','Escalations','Biometric','state','state','State','calc',false,'text'),
  ('pe_escalations','Escalations','Biometric','rm','rm_name','RM Name','calc',false,'text'),
  ('pe_escalations','Escalations','Biometric','am','am_name','AM Name','calc',false,'text'),
  ('pe_escalations','Escalations','Biometric','vn','vendor_name','Vendor Name','calc',false,'text'),
  ('pe_escalations','Escalations','Biometric','vm','vm_name','VM Name','calc',false,'text'),
  ('pe_escalations','Escalations','Biometric','esc','escalation','Escalation','input',false,'text'),
  ('pe_escalations','Escalations','Biometric','by','raised_by','Raised by','input',false,'text'),
  ('pe_escalations','Escalations','Biometric','nm','name','Name','input',false,'text'),
  ('pe_escalations','Escalations','Biometric','rev','revert','Revert','input',false,'text'),
  ('pe_escalations','Escalations','Biometric','ra','raised_at','Raised at','input',false,'timestamp'),
  ('pe_escalations','Escalations','Biometric','rv','reverted_at','Reverted at','input',false,'timestamp'),
  ('pe_escalations','Escalations','Biometric','df','difference','Difference','calc',false,'text'),
  ('pe_escalations','Escalations','Biometric','type','type_of_issue','Type of Issue','input',false,'text'),
  ('pe_escalations','Escalations','Biometric','acc','accountability','Accountability','input',false,'text'),
  ('pe_escalations','Escalations','Biometric','st','status','Status','input',false,'text'),
  ('pe_escalations','Escalations','Biometric','rel','escalation_related_to','Escalation Related To','input',false,'text'),
  ('pe_escalations','Escalations','Biometric','act','final_actionable','Final Actionable','input',false,'text'),
  ('pe_escalations','Escalations','Frisking','date','date_of_escalation','Date of Escalation','input',false,'date'),
  ('pe_escalations','Escalations','Frisking','cc','center_code','Center Code','input',false,'text'),
  ('pe_escalations','Escalations','Frisking','cn','center_name','Center Name','calc',false,'text'),
  ('pe_escalations','Escalations','Frisking','city','city','City','calc',false,'text'),
  ('pe_escalations','Escalations','Frisking','state','state','State','calc',false,'text'),
  ('pe_escalations','Escalations','Frisking','rm','rm_name','RM Name','calc',false,'text'),
  ('pe_escalations','Escalations','Frisking','am','am_name','AM Name','calc',false,'text'),
  ('pe_escalations','Escalations','Frisking','vn','vendor_name','Vendor Name','calc',false,'text'),
  ('pe_escalations','Escalations','Frisking','vm','vm_name','VM Name','calc',false,'text'),
  ('pe_escalations','Escalations','Frisking','esc','escalation','Escalation','input',false,'text'),
  ('pe_escalations','Escalations','Frisking','by','raised_by','Raised by','input',false,'text'),
  ('pe_escalations','Escalations','Frisking','nm','name','Name','input',false,'text'),
  ('pe_escalations','Escalations','Frisking','rev','revert','Revert','input',false,'text'),
  ('pe_escalations','Escalations','Frisking','ra','raised_at','Raised at','input',false,'timestamp'),
  ('pe_escalations','Escalations','Frisking','rv','reverted_at','Reverted at','input',false,'timestamp'),
  ('pe_escalations','Escalations','Frisking','df','difference','Difference','calc',false,'text'),
  ('pe_escalations','Escalations','Frisking','type','type_of_issue','Type of Issue','input',false,'text');
insert into public.pe_columns(tbl, sheet, service, k, col, label, kind, is_pct, typ) values
  ('pe_escalations','Escalations','Frisking','acc','accountability','Accountability','input',false,'text'),
  ('pe_escalations','Escalations','Frisking','st','status','Status','input',false,'text'),
  ('pe_escalations','Escalations','Frisking','rel','escalation_related_to','Escalation Related To','input',false,'text'),
  ('pe_escalations','Escalations','Frisking','act','final_actionable','Final Actionable','input',false,'text'),
  ('pe_escalations','Escalations','CSO','date','date_of_escalation','Date of Escalation','input',false,'date'),
  ('pe_escalations','Escalations','CSO','cc','center_code','Center Code','input',false,'text'),
  ('pe_escalations','Escalations','CSO','cn','center_name','Center Name','calc',false,'text'),
  ('pe_escalations','Escalations','CSO','city','city','City','calc',false,'text'),
  ('pe_escalations','Escalations','CSO','state','state','State','calc',false,'text'),
  ('pe_escalations','Escalations','CSO','rm','rm_name','RM Name','calc',false,'text'),
  ('pe_escalations','Escalations','CSO','am','am_name','AM Name','calc',false,'text'),
  ('pe_escalations','Escalations','CSO','vn','vendor_name','Vendor Name','calc',false,'text'),
  ('pe_escalations','Escalations','CSO','vm','vm_name','VM Name','calc',false,'text'),
  ('pe_escalations','Escalations','CSO','esc','escalation','Escalation','input',false,'text'),
  ('pe_escalations','Escalations','CSO','by','raised_by','Raised by','input',false,'text'),
  ('pe_escalations','Escalations','CSO','nm','name','Name','input',false,'text'),
  ('pe_escalations','Escalations','CSO','rev','revert','Revert','input',false,'text'),
  ('pe_escalations','Escalations','CSO','ra','raised_at','Raised at','input',false,'timestamp'),
  ('pe_escalations','Escalations','CSO','rv','reverted_at','Reverted at','input',false,'timestamp'),
  ('pe_escalations','Escalations','CSO','df','difference','Difference','calc',false,'text'),
  ('pe_escalations','Escalations','CSO','type','type_of_issue','Type of Issue','input',false,'text'),
  ('pe_escalations','Escalations','CSO','acc','accountability','Accountability','input',false,'text'),
  ('pe_escalations','Escalations','CSO','st','status','Status','input',false,'text'),
  ('pe_escalations','Escalations','CSO','rel','escalation_related_to','Escalation Related To','input',false,'text'),
  ('pe_escalations','Escalations','CSO','act','final_actionable','Final Actionable','input',false,'text');

-- history: typed values only (kind input / set), one change_log line per changed value
create or replace function public.pe_log_changes() returns trigger language plpgsql security definer set search_path = public as $$
declare w record; o jsonb; n jsonb; r record; sh text; rk text; pc text; sv text;
begin
  select * into w from public.who();
  n := case when tg_op <> 'DELETE' then to_jsonb(new) end;
  o := case when tg_op <> 'INSERT' then to_jsonb(old) end;
  pc := coalesce(n->>'project_code', o->>'project_code'); sv := coalesce(n->>'service', o->>'service');
  select min(c.sheet) into sh from pe_columns c where c.tbl = tg_table_name;
  rk := sv || ' ' || coalesce(sh, tg_table_name) || ' ' || coalesce(n->>'row_key', o->>'row_key');
  if tg_op = 'DELETE' then
    insert into change_log(actor_id, actor_email, actor_name, table_name, project_code, row_key, action, field, old_value, new_value)
    values (w.uid, w.email, w.name, tg_table_name, pc, rk, 'deleted', null, null, null);
    return null;
  end if;
  for r in select c.col, min(c.label) as label from pe_columns c where c.tbl = tg_table_name and c.service = sv and c.kind in ('input','set') group by c.col loop
    if coalesce(o->>r.col, o->'extra'->>r.col, '') is distinct from coalesce(n->>r.col, n->'extra'->>r.col, '') then
      insert into change_log(actor_id, actor_email, actor_name, table_name, project_code, row_key, action, field, old_value, new_value)
      values (w.uid, w.email, w.name, tg_table_name, pc, rk, case when tg_op = 'INSERT' or coalesce(o->>r.col, o->'extra'->>r.col, '') = '' then 'added' else 'modified' end,
              r.label, nullif(coalesce(o->>r.col, o->'extra'->>r.col), ''), nullif(coalesce(n->>r.col, n->'extra'->>r.col), ''));
    end if;
  end loop;
  return null;
end $$;

-- ACH Audit
create table if not exists public.pe_ach_audit (project_code text not null, service text not null, row_key text not null,
  extra jsonb not null default '{}'::jsonb, snapshot_at timestamptz, snapshot_by_name text,
  updated_by uuid default auth.uid(), updated_by_name text, updated_at timestamptz not null default now(), primary key (project_code, service, row_key));
alter table public.pe_ach_audit add column if not exists project_code_shown text,
  add column if not exists state text,
  add column if not exists city text,
  add column if not exists vendor_name text,
  add column if not exists vm_name text,
  add column if not exists city_head_name_and_no text,
  add column if not exists rm_name text,
  add column if not exists total_center numeric,
  add column if not exists total_man numeric,
  add column if not exists no_of_shifts numeric,
  add column if not exists city_head_knows_rm_brief_status text,
  add column if not exists no_of_shifts_known text,
  add column if not exists knows_reporting_date_and_time text,
  add column if not exists knows_the_device_fps_iris_palm text,
  add column if not exists knows_biometric_point_at_entry_inside text,
  add column if not exists knowledge_questions numeric,
  add column if not exists pct_knowledge numeric,
  add column if not exists call_done_status text,
  add column if not exists remark text,
  add column if not exists auditor_name text,
  add column if not exists calling_recording_mode text,
  add column if not exists duration_seconds numeric,
  add column if not exists recording_url text,
  add column if not exists rm_call_received text,
  add column if not exists rm_name_stated_by_operator text,
  add column if not exists shift_count_stated_by_operator text,
  add column if not exists reporting_time_stated_by_operator text,
  add column if not exists biometric_location_stated_by_operator text,
  add column if not exists biometric_service_type_stated_by_operator text,
  add column if not exists knows_how_hhmd_and_the_enclosure_work text,
  add column if not exists knows_frisking_point_at_entry_inside text,
  add column if not exists rm_name_stated_by_supervisor text,
  add column if not exists shift_count_stated_by_supervisor text,
  add column if not exists hhmd_and_frisking_process_awareness text,
  add column if not exists reporting_time_stated_by_supervisor text,
  add column if not exists frisking_location_stated_by_supervisor text,
  add column if not exists knows_how_to_fill_the_google_link_form text,
  add column if not exists rm_name_stated_by_cso text,
  add column if not exists hhmd_frisking_awareness text,
  add column if not exists reporting_time_awareness text,
  add column if not exists google_link_form_awareness text,
  add column if not exists reporting_time_stated_by_cso text,
  add column if not exists biometric_service_stated_by_cso text,
  add column if not exists biometric_location_stated_by_cso text,
  add column if not exists shift_count_stated_by_cso text;
alter table public.pe_ach_audit enable row level security;
drop policy if exists pe_read on public.pe_ach_audit;
create policy pe_read on public.pe_ach_audit for select to authenticated using (app_role() in ('Super Admin','Admin','Special') or can_scope_project(project_code));
drop policy if exists pe_ins on public.pe_ach_audit;
create policy pe_ins on public.pe_ach_audit for insert to authenticated with check (public.pe_can_edit(project_code, 'ACH Audit'));
drop policy if exists pe_upd on public.pe_ach_audit;
create policy pe_upd on public.pe_ach_audit for update to authenticated using (public.pe_can_edit(project_code, 'ACH Audit')) with check (public.pe_can_edit(project_code, 'ACH Audit'));
drop policy if exists pe_del on public.pe_ach_audit;
create policy pe_del on public.pe_ach_audit for delete to authenticated using (public.pe_can_edit(project_code, 'ACH Audit'));
grant select, insert, update, delete on public.pe_ach_audit to authenticated;
drop trigger if exists pe_log on public.pe_ach_audit;
create trigger pe_log after insert or update or delete on public.pe_ach_audit for each row execute function public.pe_log_changes();

-- RM & AM Audit
create table if not exists public.pe_rm_am_audit (project_code text not null, service text not null, row_key text not null,
  extra jsonb not null default '{}'::jsonb, snapshot_at timestamptz, snapshot_by_name text,
  updated_by uuid default auth.uid(), updated_by_name text, updated_at timestamptz not null default now(), primary key (project_code, service, row_key));
alter table public.pe_rm_am_audit add column if not exists project text,
  add column if not exists rm_name text,
  add column if not exists am_name text,
  add column if not exists am_id text,
  add column if not exists state text,
  add column if not exists city text,
  add column if not exists vendor text,
  add column if not exists ach_name_and_no text,
  add column if not exists no_of_centers_allotted numeric,
  add column if not exists manpower_count numeric,
  add column if not exists biometric_location text,
  add column if not exists class_room_planner_shared text,
  add column if not exists group_created text,
  add column if not exists am_saved_supervisor_contact text,
  add column if not exists am_saved_city_head_contact text,
  add column if not exists credentials_shared_to_city_head text,
  add column if not exists interactive_normal_video_shared text,
  add column if not exists correct_csr_format_shared text,
  add column if not exists hologram_info text,
  add column if not exists rm_saved_city_head_contact text,
  add column if not exists rm_shared_video_to_city_head text,
  add column if not exists final numeric,
  add column if not exists final_pct numeric,
  add column if not exists rm_allotment text,
  add column if not exists am_allotment text,
  add column if not exists remarks text,
  add column if not exists am_saved_head_guard_contact text,
  add column if not exists material_handover_shared text,
  add column if not exists am_saved_jco_contact text,
  add column if not exists correct_training_video text,
  add column if not exists link_shared_in_group text;
alter table public.pe_rm_am_audit enable row level security;
drop policy if exists pe_read on public.pe_rm_am_audit;
create policy pe_read on public.pe_rm_am_audit for select to authenticated using (app_role() in ('Super Admin','Admin','Special') or can_scope_project(project_code));
drop policy if exists pe_ins on public.pe_rm_am_audit;
create policy pe_ins on public.pe_rm_am_audit for insert to authenticated with check (public.pe_can_edit(project_code, 'RM & AM Audit'));
drop policy if exists pe_upd on public.pe_rm_am_audit;
create policy pe_upd on public.pe_rm_am_audit for update to authenticated using (public.pe_can_edit(project_code, 'RM & AM Audit')) with check (public.pe_can_edit(project_code, 'RM & AM Audit'));
drop policy if exists pe_del on public.pe_rm_am_audit;
create policy pe_del on public.pe_rm_am_audit for delete to authenticated using (public.pe_can_edit(project_code, 'RM & AM Audit'));
grant select, insert, update, delete on public.pe_rm_am_audit to authenticated;
drop trigger if exists pe_log on public.pe_rm_am_audit;
create trigger pe_log after insert or update or delete on public.pe_rm_am_audit for each row execute function public.pe_log_changes();

-- Selfie Audit
create table if not exists public.pe_selfie_audit (project_code text not null, service text not null, row_key text not null,
  extra jsonb not null default '{}'::jsonb, snapshot_at timestamptz, snapshot_by_name text,
  updated_by uuid default auth.uid(), updated_by_name text, updated_at timestamptz not null default now(), primary key (project_code, service, row_key));
alter table public.pe_selfie_audit add column if not exists client_code text,
  add column if not exists center_code text,
  add column if not exists center_name text,
  add column if not exists city text,
  add column if not exists state text,
  add column if not exists rm_name text,
  add column if not exists am_name text,
  add column if not exists vendor_name text,
  add column if not exists vm_name text,
  add column if not exists ach_name_and_no text,
  add column if not exists total_bio_op_required numeric,
  add column if not exists manpower_reached_exam_day_calling numeric,
  add column if not exists exam_date date,
  add column if not exists shifts text,
  add column if not exists geo_tag_time text,
  add column if not exists geo_tagging_selfie text,
  add column if not exists manpower_reached_count numeric,
  add column if not exists improper_manpower_count numeric,
  add column if not exists proper_manpower_count numeric,
  add column if not exists remarks text,
  add column if not exists other_remarks text,
  add column if not exists auditor_name_and_contact text,
  add column if not exists exit_selfie_exam_day_calling text,
  add column if not exists exit_selfie text,
  add column if not exists exit_selfie_count numeric,
  add column if not exists vc text,
  add column if not exists supervisor_name_and_number text,
  add column if not exists no_guard_m numeric,
  add column if not exists no_guard_f numeric,
  add column if not exists crowd_baggage numeric,
  add column if not exists total_guards_required numeric,
  add column if not exists quality_of_guards text,
  add column if not exists guards_criteria text,
  add column if not exists issues text,
  add column if not exists head_guard_name_and_number text,
  add column if not exists total_cso_required numeric,
  add column if not exists age_criteria text,
  add column if not exists groomed_not_groomed text,
  add column if not exists jco_name_and_no text;
alter table public.pe_selfie_audit enable row level security;
drop policy if exists pe_read on public.pe_selfie_audit;
create policy pe_read on public.pe_selfie_audit for select to authenticated using (app_role() in ('Super Admin','Admin','Special') or can_scope_project(project_code));
drop policy if exists pe_ins on public.pe_selfie_audit;
create policy pe_ins on public.pe_selfie_audit for insert to authenticated with check (public.pe_can_edit(project_code, 'Selfie Audit'));
drop policy if exists pe_upd on public.pe_selfie_audit;
create policy pe_upd on public.pe_selfie_audit for update to authenticated using (public.pe_can_edit(project_code, 'Selfie Audit')) with check (public.pe_can_edit(project_code, 'Selfie Audit'));
drop policy if exists pe_del on public.pe_selfie_audit;
create policy pe_del on public.pe_selfie_audit for delete to authenticated using (public.pe_can_edit(project_code, 'Selfie Audit'));
grant select, insert, update, delete on public.pe_selfie_audit to authenticated;
drop trigger if exists pe_log on public.pe_selfie_audit;
create trigger pe_log after insert or update or delete on public.pe_selfie_audit for each row execute function public.pe_log_changes();

-- Reporting Time
create table if not exists public.pe_reporting_time (project_code text not null, service text not null, row_key text not null,
  extra jsonb not null default '{}'::jsonb, snapshot_at timestamptz, snapshot_by_name text,
  updated_by uuid default auth.uid(), updated_by_name text, updated_at timestamptz not null default now(), primary key (project_code, service, row_key));
alter table public.pe_reporting_time add column if not exists role text,
  add column if not exists name text,
  add column if not exists rm text,
  add column if not exists assigned_by_pm text,
  add column if not exists reported_at_hh_mm_or_on_time text,
  add column if not exists reporting_pct numeric,
  add column if not exists remarks text,
  add column if not exists setting_pm text;
alter table public.pe_reporting_time enable row level security;
drop policy if exists pe_read on public.pe_reporting_time;
create policy pe_read on public.pe_reporting_time for select to authenticated using (app_role() in ('Super Admin','Admin','Special') or can_scope_project(project_code));
drop policy if exists pe_ins on public.pe_reporting_time;
create policy pe_ins on public.pe_reporting_time for insert to authenticated with check (public.pe_can_edit(project_code, 'Reporting Time'));
drop policy if exists pe_upd on public.pe_reporting_time;
create policy pe_upd on public.pe_reporting_time for update to authenticated using (public.pe_can_edit(project_code, 'Reporting Time')) with check (public.pe_can_edit(project_code, 'Reporting Time'));
drop policy if exists pe_del on public.pe_reporting_time;
create policy pe_del on public.pe_reporting_time for delete to authenticated using (public.pe_can_edit(project_code, 'Reporting Time'));
grant select, insert, update, delete on public.pe_reporting_time to authenticated;
drop trigger if exists pe_log on public.pe_reporting_time;
create trigger pe_log after insert or update or delete on public.pe_reporting_time for each row execute function public.pe_log_changes();

-- Project Stats
create table if not exists public.pe_project_stats_rm (project_code text not null, service text not null, row_key text not null,
  extra jsonb not null default '{}'::jsonb, snapshot_at timestamptz, snapshot_by_name text,
  updated_by uuid default auth.uid(), updated_by_name text, updated_at timestamptz not null default now(), primary key (project_code, service, row_key));
alter table public.pe_project_stats_rm add column if not exists project_code_shown text,
  add column if not exists rm_name text,
  add column if not exists max_centers numeric,
  add column if not exists max_opr_count numeric,
  add column if not exists total_centers_all_day numeric,
  add column if not exists total_opr_all_day numeric,
  add column if not exists manpower_confirmed numeric,
  add column if not exists manpower_confirmed_pct numeric,
  add column if not exists aadhaar_no_received numeric,
  add column if not exists pct_aadhaar_received numeric,
  add column if not exists op_photo_received numeric,
  add column if not exists op_photo_pct numeric,
  add column if not exists no_of_mock_done numeric,
  add column if not exists pct_of_mock_done numeric,
  add column if not exists total_centers_in_all_shifts numeric,
  add column if not exists centers_dd_done_lt_op numeric,
  add column if not exists centers_profile_created numeric,
  add column if not exists transactions_done_lt_op numeric,
  add column if not exists no_of_centers_matched numeric,
  add column if not exists present_candidates numeric,
  add column if not exists missed_candidates numeric,
  add column if not exists rm_reporting_pct numeric,
  add column if not exists no_of_am_s_allotted numeric,
  add column if not exists pct_of_am_s_reported_on_time numeric,
  add column if not exists no_of_proper_csr_received numeric,
  add column if not exists pct_of_proper_csr_received numeric,
  add column if not exists rm_marks numeric,
  add column if not exists ranking numeric,
  add column if not exists chatbot_responses numeric,
  add column if not exists centers_where_guards_are_in_uniform numeric,
  add column if not exists enclosure_image_received numeric,
  add column if not exists material_handover_photo_received_centers numeric,
  add column if not exists centers_where_guards_are_less_than_required numeric,
  add column if not exists jcos_30_years_or_above numeric,
  add column if not exists pct_jcos_30_years_or_above numeric,
  add column if not exists manpower_with_graduation numeric,
  add column if not exists responses_on_the_google_form_link numeric;
alter table public.pe_project_stats_rm enable row level security;
drop policy if exists pe_read on public.pe_project_stats_rm;
create policy pe_read on public.pe_project_stats_rm for select to authenticated using (app_role() in ('Super Admin','Admin','Special') or can_scope_project(project_code));
drop policy if exists pe_ins on public.pe_project_stats_rm;
create policy pe_ins on public.pe_project_stats_rm for insert to authenticated with check (public.pe_can_edit(project_code, 'Project Stats'));
drop policy if exists pe_upd on public.pe_project_stats_rm;
create policy pe_upd on public.pe_project_stats_rm for update to authenticated using (public.pe_can_edit(project_code, 'Project Stats')) with check (public.pe_can_edit(project_code, 'Project Stats'));
drop policy if exists pe_del on public.pe_project_stats_rm;
create policy pe_del on public.pe_project_stats_rm for delete to authenticated using (public.pe_can_edit(project_code, 'Project Stats'));
grant select, insert, update, delete on public.pe_project_stats_rm to authenticated;
drop trigger if exists pe_log on public.pe_project_stats_rm;
create trigger pe_log after insert or update or delete on public.pe_project_stats_rm for each row execute function public.pe_log_changes();

-- Project Stats (VM)
create table if not exists public.pe_project_stats_vm (project_code text not null, service text not null, row_key text not null,
  extra jsonb not null default '{}'::jsonb, snapshot_at timestamptz, snapshot_by_name text,
  updated_by uuid default auth.uid(), updated_by_name text, updated_at timestamptz not null default now(), primary key (project_code, service, row_key));
alter table public.pe_project_stats_vm add column if not exists project_code_shown text,
  add column if not exists vm_name text,
  add column if not exists state text,
  add column if not exists city text,
  add column if not exists vendor text,
  add column if not exists vendor_code text,
  add column if not exists ach_name_and_no text,
  add column if not exists max_centers numeric,
  add column if not exists max_opr_count numeric,
  add column if not exists total_centers_all_day numeric,
  add column if not exists total_opr_all_day numeric,
  add column if not exists manpower_confirmed numeric,
  add column if not exists manpower_confirmed_pct numeric,
  add column if not exists aadhaar_received numeric,
  add column if not exists pct_aadhaar numeric,
  add column if not exists mock_done numeric,
  add column if not exists pct_mock numeric,
  add column if not exists centers_dd_done_lt_op numeric,
  add column if not exists centers_profile_created numeric,
  add column if not exists transactions_done_lt_op numeric,
  add column if not exists vm_reporting_pct numeric,
  add column if not exists pre_exam_pct numeric,
  add column if not exists proper_csr_received numeric,
  add column if not exists no_of_centers_matched numeric,
  add column if not exists material_reverse_after_exam_pct numeric,
  add column if not exists rm_vendor_rating_pct numeric,
  add column if not exists post_exam_pct numeric,
  add column if not exists ach_audit_pct numeric,
  add column if not exists vm_total_marks numeric,
  add column if not exists rank numeric;
alter table public.pe_project_stats_vm enable row level security;
drop policy if exists pe_read on public.pe_project_stats_vm;
create policy pe_read on public.pe_project_stats_vm for select to authenticated using (app_role() in ('Super Admin','Admin','Special') or can_scope_project(project_code));
drop policy if exists pe_ins on public.pe_project_stats_vm;
create policy pe_ins on public.pe_project_stats_vm for insert to authenticated with check (public.pe_can_edit(project_code, 'Project Stats (VM)'));
drop policy if exists pe_upd on public.pe_project_stats_vm;
create policy pe_upd on public.pe_project_stats_vm for update to authenticated using (public.pe_can_edit(project_code, 'Project Stats (VM)')) with check (public.pe_can_edit(project_code, 'Project Stats (VM)'));
drop policy if exists pe_del on public.pe_project_stats_vm;
create policy pe_del on public.pe_project_stats_vm for delete to authenticated using (public.pe_can_edit(project_code, 'Project Stats (VM)'));
grant select, insert, update, delete on public.pe_project_stats_vm to authenticated;
drop trigger if exists pe_log on public.pe_project_stats_vm;
create trigger pe_log after insert or update or delete on public.pe_project_stats_vm for each row execute function public.pe_log_changes();

-- Project Stats (AM)
create table if not exists public.pe_project_stats_am (project_code text not null, service text not null, row_key text not null,
  extra jsonb not null default '{}'::jsonb, snapshot_at timestamptz, snapshot_by_name text,
  updated_by uuid default auth.uid(), updated_by_name text, updated_at timestamptz not null default now(), primary key (project_code, service, row_key));
alter table public.pe_project_stats_am add column if not exists project_code_shown text,
  add column if not exists rm_name text,
  add column if not exists am_name text,
  add column if not exists am_id text,
  add column if not exists max_centers numeric,
  add column if not exists max_opr_count numeric,
  add column if not exists total_centers_all_day numeric,
  add column if not exists total_opr_all_day numeric,
  add column if not exists manpower_confirmed numeric,
  add column if not exists manpower_confirmed_pct numeric,
  add column if not exists op_photo_received numeric,
  add column if not exists op_photo_pct numeric,
  add column if not exists aadhaar_received numeric,
  add column if not exists pct_aadhaar numeric,
  add column if not exists mock_done numeric,
  add column if not exists pct_mock numeric,
  add column if not exists am_reporting_pct numeric,
  add column if not exists proper_csr_received numeric,
  add column if not exists pct_proper_csr numeric,
  add column if not exists am_marks numeric,
  add column if not exists ranking numeric;
alter table public.pe_project_stats_am enable row level security;
drop policy if exists pe_read on public.pe_project_stats_am;
create policy pe_read on public.pe_project_stats_am for select to authenticated using (app_role() in ('Super Admin','Admin','Special') or can_scope_project(project_code));
drop policy if exists pe_ins on public.pe_project_stats_am;
create policy pe_ins on public.pe_project_stats_am for insert to authenticated with check (public.pe_can_edit(project_code, 'Project Stats (AM)'));
drop policy if exists pe_upd on public.pe_project_stats_am;
create policy pe_upd on public.pe_project_stats_am for update to authenticated using (public.pe_can_edit(project_code, 'Project Stats (AM)')) with check (public.pe_can_edit(project_code, 'Project Stats (AM)'));
drop policy if exists pe_del on public.pe_project_stats_am;
create policy pe_del on public.pe_project_stats_am for delete to authenticated using (public.pe_can_edit(project_code, 'Project Stats (AM)'));
grant select, insert, update, delete on public.pe_project_stats_am to authenticated;
drop trigger if exists pe_log on public.pe_project_stats_am;
create trigger pe_log after insert or update or delete on public.pe_project_stats_am for each row execute function public.pe_log_changes();

-- Rating by PM
create table if not exists public.pe_rating_by_pm (project_code text not null, service text not null, row_key text not null,
  extra jsonb not null default '{}'::jsonb, snapshot_at timestamptz, snapshot_by_name text,
  updated_by uuid default auth.uid(), updated_by_name text, updated_at timestamptz not null default now(), primary key (project_code, service, row_key));
alter table public.pe_rating_by_pm add column if not exists rm_name text,
  add column if not exists team_management_0_2 numeric,
  add column if not exists punctuality_0_2 numeric,
  add column if not exists problem_solving_skill_0_2 numeric,
  add column if not exists vendor_management_0_2 numeric,
  add column if not exists project_closure_0_2 numeric,
  add column if not exists total_out_of_10 numeric;
alter table public.pe_rating_by_pm enable row level security;
drop policy if exists pe_read on public.pe_rating_by_pm;
create policy pe_read on public.pe_rating_by_pm for select to authenticated using (app_role() in ('Super Admin','Admin','Special') or can_scope_project(project_code));
drop policy if exists pe_ins on public.pe_rating_by_pm;
create policy pe_ins on public.pe_rating_by_pm for insert to authenticated with check (public.pe_can_edit(project_code, 'Rating by PM'));
drop policy if exists pe_upd on public.pe_rating_by_pm;
create policy pe_upd on public.pe_rating_by_pm for update to authenticated using (public.pe_can_edit(project_code, 'Rating by PM')) with check (public.pe_can_edit(project_code, 'Rating by PM'));
drop policy if exists pe_del on public.pe_rating_by_pm;
create policy pe_del on public.pe_rating_by_pm for delete to authenticated using (public.pe_can_edit(project_code, 'Rating by PM'));
grant select, insert, update, delete on public.pe_rating_by_pm to authenticated;
drop trigger if exists pe_log on public.pe_rating_by_pm;
create trigger pe_log after insert or update or delete on public.pe_rating_by_pm for each row execute function public.pe_log_changes();

-- Final Dashboard
create table if not exists public.pe_final_dashboard_rm (project_code text not null, service text not null, row_key text not null,
  extra jsonb not null default '{}'::jsonb, snapshot_at timestamptz, snapshot_by_name text,
  updated_by uuid default auth.uid(), updated_by_name text, updated_at timestamptz not null default now(), primary key (project_code, service, row_key));
alter table public.pe_final_dashboard_rm add column if not exists project_code_shown text,
  add column if not exists rm_name text,
  add column if not exists ach_audit_pct numeric,
  add column if not exists ach_audit_25 numeric,
  add column if not exists rm_and_am_audit_pct numeric,
  add column if not exists rm_and_am_audit_25 numeric,
  add column if not exists project_stats_pct numeric,
  add column if not exists project_stats_40 numeric,
  add column if not exists rating_by_pm_10 numeric,
  add column if not exists total_100 numeric,
  add column if not exists ranking numeric,
  add column if not exists total_centers numeric;
alter table public.pe_final_dashboard_rm enable row level security;
drop policy if exists pe_read on public.pe_final_dashboard_rm;
create policy pe_read on public.pe_final_dashboard_rm for select to authenticated using (app_role() in ('Super Admin','Admin','Special') or can_scope_project(project_code));
drop policy if exists pe_ins on public.pe_final_dashboard_rm;
create policy pe_ins on public.pe_final_dashboard_rm for insert to authenticated with check (public.pe_can_edit(project_code, 'Final Dashboard'));
drop policy if exists pe_upd on public.pe_final_dashboard_rm;
create policy pe_upd on public.pe_final_dashboard_rm for update to authenticated using (public.pe_can_edit(project_code, 'Final Dashboard')) with check (public.pe_can_edit(project_code, 'Final Dashboard'));
drop policy if exists pe_del on public.pe_final_dashboard_rm;
create policy pe_del on public.pe_final_dashboard_rm for delete to authenticated using (public.pe_can_edit(project_code, 'Final Dashboard'));
grant select, insert, update, delete on public.pe_final_dashboard_rm to authenticated;
drop trigger if exists pe_log on public.pe_final_dashboard_rm;
create trigger pe_log after insert or update or delete on public.pe_final_dashboard_rm for each row execute function public.pe_log_changes();

-- Vendor Score
create table if not exists public.pe_vendor_score (project_code text not null, service text not null, row_key text not null,
  extra jsonb not null default '{}'::jsonb, snapshot_at timestamptz, snapshot_by_name text,
  updated_by uuid default auth.uid(), updated_by_name text, updated_at timestamptz not null default now(), primary key (project_code, service, row_key));
alter table public.pe_vendor_score add column if not exists project_name text,
  add column if not exists zm text,
  add column if not exists vendor_code text,
  add column if not exists vendor_name text,
  add column if not exists state text,
  add column if not exists city text,
  add column if not exists total_centers numeric,
  add column if not exists manpower_count numeric,
  add column if not exists pre_exam_marks_25 numeric,
  add column if not exists pre_exam_pct numeric,
  add column if not exists post_exam_marks_40 numeric,
  add column if not exists post_exam_pct numeric,
  add column if not exists ach_audit_marks_25 numeric,
  add column if not exists ach_audit_pct numeric,
  add column if not exists ratings_by_rm_10 numeric,
  add column if not exists ratings_by_rm_pct numeric,
  add column if not exists final_score_100 numeric;
alter table public.pe_vendor_score enable row level security;
drop policy if exists pe_read on public.pe_vendor_score;
create policy pe_read on public.pe_vendor_score for select to authenticated using (app_role() in ('Super Admin','Admin','Special') or can_scope_project(project_code));
drop policy if exists pe_ins on public.pe_vendor_score;
create policy pe_ins on public.pe_vendor_score for insert to authenticated with check (public.pe_can_edit(project_code, 'Vendor Score'));
drop policy if exists pe_upd on public.pe_vendor_score;
create policy pe_upd on public.pe_vendor_score for update to authenticated using (public.pe_can_edit(project_code, 'Vendor Score')) with check (public.pe_can_edit(project_code, 'Vendor Score'));
drop policy if exists pe_del on public.pe_vendor_score;
create policy pe_del on public.pe_vendor_score for delete to authenticated using (public.pe_can_edit(project_code, 'Vendor Score'));
grant select, insert, update, delete on public.pe_vendor_score to authenticated;
drop trigger if exists pe_log on public.pe_vendor_score;
create trigger pe_log after insert or update or delete on public.pe_vendor_score for each row execute function public.pe_log_changes();

-- VM Score
create table if not exists public.pe_vm_score (project_code text not null, service text not null, row_key text not null,
  extra jsonb not null default '{}'::jsonb, snapshot_at timestamptz, snapshot_by_name text,
  updated_by uuid default auth.uid(), updated_by_name text, updated_at timestamptz not null default now(), primary key (project_code, service, row_key));
alter table public.pe_vm_score add column if not exists project_name text,
  add column if not exists vm_name text,
  add column if not exists zm text,
  add column if not exists total_centers numeric,
  add column if not exists manpower_count numeric,
  add column if not exists pre_exam_pct numeric,
  add column if not exists pre_exam_marks_25 numeric,
  add column if not exists post_exam_pct numeric,
  add column if not exists post_exam_marks_25 numeric,
  add column if not exists project_closure_pct numeric,
  add column if not exists project_closure_marks_40 numeric,
  add column if not exists pm_marks_out_of_10 numeric,
  add column if not exists final_marks_100 numeric,
  add column if not exists final_pct numeric;
alter table public.pe_vm_score enable row level security;
drop policy if exists pe_read on public.pe_vm_score;
create policy pe_read on public.pe_vm_score for select to authenticated using (app_role() in ('Super Admin','Admin','Special') or can_scope_project(project_code));
drop policy if exists pe_ins on public.pe_vm_score;
create policy pe_ins on public.pe_vm_score for insert to authenticated with check (public.pe_can_edit(project_code, 'VM Score'));
drop policy if exists pe_upd on public.pe_vm_score;
create policy pe_upd on public.pe_vm_score for update to authenticated using (public.pe_can_edit(project_code, 'VM Score')) with check (public.pe_can_edit(project_code, 'VM Score'));
drop policy if exists pe_del on public.pe_vm_score;
create policy pe_del on public.pe_vm_score for delete to authenticated using (public.pe_can_edit(project_code, 'VM Score'));
grant select, insert, update, delete on public.pe_vm_score to authenticated;
drop trigger if exists pe_log on public.pe_vm_score;
create trigger pe_log after insert or update or delete on public.pe_vm_score for each row execute function public.pe_log_changes();

-- AM Score
create table if not exists public.pe_am_score (project_code text not null, service text not null, row_key text not null,
  extra jsonb not null default '{}'::jsonb, snapshot_at timestamptz, snapshot_by_name text,
  updated_by uuid default auth.uid(), updated_by_name text, updated_at timestamptz not null default now(), primary key (project_code, service, row_key));
alter table public.pe_am_score add column if not exists project_code_shown text,
  add column if not exists rm_name text,
  add column if not exists am_name text,
  add column if not exists am_id text,
  add column if not exists total_centers numeric,
  add column if not exists manpower_count numeric,
  add column if not exists rm_and_am_audit_pct numeric,
  add column if not exists project_stats_pct numeric,
  add column if not exists rm_and_am_audit_30 numeric,
  add column if not exists project_stats_70 numeric,
  add column if not exists final_score_100 numeric,
  add column if not exists am_assessment_pct numeric,
  add column if not exists l_and_d_score numeric,
  add column if not exists trainer text;
alter table public.pe_am_score enable row level security;
drop policy if exists pe_read on public.pe_am_score;
create policy pe_read on public.pe_am_score for select to authenticated using (app_role() in ('Super Admin','Admin','Special') or can_scope_project(project_code));
drop policy if exists pe_ins on public.pe_am_score;
create policy pe_ins on public.pe_am_score for insert to authenticated with check (public.pe_can_edit(project_code, 'AM Score'));
drop policy if exists pe_upd on public.pe_am_score;
create policy pe_upd on public.pe_am_score for update to authenticated using (public.pe_can_edit(project_code, 'AM Score')) with check (public.pe_can_edit(project_code, 'AM Score'));
drop policy if exists pe_del on public.pe_am_score;
create policy pe_del on public.pe_am_score for delete to authenticated using (public.pe_can_edit(project_code, 'AM Score'));
grant select, insert, update, delete on public.pe_am_score to authenticated;
drop trigger if exists pe_log on public.pe_am_score;
create trigger pe_log after insert or update or delete on public.pe_am_score for each row execute function public.pe_log_changes();

-- PM Score
create table if not exists public.pe_pm_score (project_code text not null, service text not null, row_key text not null,
  extra jsonb not null default '{}'::jsonb, snapshot_at timestamptz, snapshot_by_name text,
  updated_by uuid default auth.uid(), updated_by_name text, updated_at timestamptz not null default now(), primary key (project_code, service, row_key));
alter table public.pe_pm_score add column if not exists project_code_shown text,
  add column if not exists service_shown text,
  add column if not exists pm_name text,
  add column if not exists total_centers numeric,
  add column if not exists dimension_check_3 text,
  add column if not exists material_requirement_confirmed_to_scm_3 text,
  add column if not exists it_asset_request_3 text,
  add column if not exists sow_shared_with_rms_3 text,
  add column if not exists training_videos_shared_3 text,
  add column if not exists informed_rm_for_csr_hard_copies_3 text,
  add column if not exists mock_day_csr_3 text,
  add column if not exists exam_day_csr_3 text,
  add column if not exists list_shared_with_delivery_3 text,
  add column if not exists hotel_booking_before_4_pm_3 text,
  add column if not exists tech_audit_out_of_10 numeric,
  add column if not exists vendor_coordination_and_management_pct numeric,
  add column if not exists pre_exam_45 numeric,
  add column if not exists rm_project_stats_average numeric,
  add column if not exists client_escalations_closed_pct numeric,
  add column if not exists rm_performance_25 numeric,
  add column if not exists google_sheet_rm_am_checklist_verified_5 text,
  add column if not exists punctuality_5 text,
  add column if not exists selfies_5 text,
  add column if not exists csr_soft_copies_5 text,
  add column if not exists csr_hard_copies_5 text,
  add column if not exists feedback_to_low_performer_rms_5 text,
  add column if not exists post_exam_30 numeric,
  add column if not exists total_100 numeric;
alter table public.pe_pm_score enable row level security;
drop policy if exists pe_read on public.pe_pm_score;
create policy pe_read on public.pe_pm_score for select to authenticated using (app_role() in ('Super Admin','Admin','Special') or can_scope_project(project_code));
drop policy if exists pe_ins on public.pe_pm_score;
create policy pe_ins on public.pe_pm_score for insert to authenticated with check (public.pe_can_edit(project_code, 'PM Score'));
drop policy if exists pe_upd on public.pe_pm_score;
create policy pe_upd on public.pe_pm_score for update to authenticated using (public.pe_can_edit(project_code, 'PM Score')) with check (public.pe_can_edit(project_code, 'PM Score'));
drop policy if exists pe_del on public.pe_pm_score;
create policy pe_del on public.pe_pm_score for delete to authenticated using (public.pe_can_edit(project_code, 'PM Score'));
grant select, insert, update, delete on public.pe_pm_score to authenticated;
drop trigger if exists pe_log on public.pe_pm_score;
create trigger pe_log after insert or update or delete on public.pe_pm_score for each row execute function public.pe_log_changes();

-- Escalations
create table if not exists public.pe_escalations (project_code text not null, service text not null, row_key text not null,
  extra jsonb not null default '{}'::jsonb, snapshot_at timestamptz, snapshot_by_name text,
  updated_by uuid default auth.uid(), updated_by_name text, updated_at timestamptz not null default now(), primary key (project_code, service, row_key));
alter table public.pe_escalations add column if not exists date_of_escalation date,
  add column if not exists center_code text,
  add column if not exists center_name text,
  add column if not exists city text,
  add column if not exists state text,
  add column if not exists rm_name text,
  add column if not exists am_name text,
  add column if not exists vendor_name text,
  add column if not exists vm_name text,
  add column if not exists escalation text,
  add column if not exists raised_by text,
  add column if not exists name text,
  add column if not exists revert text,
  add column if not exists raised_at timestamp,
  add column if not exists reverted_at timestamp,
  add column if not exists difference text,
  add column if not exists type_of_issue text,
  add column if not exists accountability text,
  add column if not exists status text,
  add column if not exists escalation_related_to text,
  add column if not exists final_actionable text;
alter table public.pe_escalations enable row level security;
drop policy if exists pe_read on public.pe_escalations;
create policy pe_read on public.pe_escalations for select to authenticated using (app_role() in ('Super Admin','Admin','Special') or can_scope_project(project_code));
drop policy if exists pe_ins on public.pe_escalations;
create policy pe_ins on public.pe_escalations for insert to authenticated with check (public.pe_can_edit(project_code, 'Escalations'));
drop policy if exists pe_upd on public.pe_escalations;
create policy pe_upd on public.pe_escalations for update to authenticated using (public.pe_can_edit(project_code, 'Escalations')) with check (public.pe_can_edit(project_code, 'Escalations'));
drop policy if exists pe_del on public.pe_escalations;
create policy pe_del on public.pe_escalations for delete to authenticated using (public.pe_can_edit(project_code, 'Escalations'));
grant select, insert, update, delete on public.pe_escalations to authenticated;
drop trigger if exists pe_log on public.pe_escalations;
create trigger pe_log after insert or update or delete on public.pe_escalations for each row execute function public.pe_log_changes();

-- history of one typed value (or of a whole row when p_label is null), for anyone who can see the sheet
create or replace function public.pe_cell_history(p_table text, p_project text, p_service text, p_row_key text, p_label text)
returns table(at timestamptz, actor_name text, actor_email text, action text, field text, old_value text, new_value text)
language plpgsql stable security definer set search_path = public as $$
declare sh text;
begin
  if app_role() is null then raise exception 'Sign in first'; end if;
  select min(sheet) into sh from pe_columns where tbl = p_table;
  if sh is null then raise exception 'No history for %', p_table; end if;
  if not (app_role() in ('Super Admin','Admin','Special') or can_scope_project(p_project)) then raise exception 'Not allowed'; end if;
  return query
    select c.at, c.actor_name, c.actor_email, c.action, c.field, c.old_value, c.new_value
      from change_log c
     where c.table_name = p_table and c.project_code = p_project and c.row_key = p_service || ' ' || sh || ' ' || p_row_key
       and (p_label is null or c.field = p_label)
     order by c.at desc limit 200;
end $$;
revoke all on function public.pe_cell_history(text, text, text, text, text) from public, anon;
grant execute on function public.pe_cell_history(text, text, text, text, text) to authenticated;
