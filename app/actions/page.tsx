import type { Metadata } from "next";
import { Card, Field, inputCls, Main, PageTitle, Pill, Stepper, TableScroll } from "@/components/ui";
import { ACTIONS, STATUS_TONE } from "@/lib/mock-data";

export const metadata: Metadata = { title: "Action tracker" };

const td = "px-3 py-3";

export default function ActionsPage() {
  const [first, ...rest] = ACTIONS;
  return (
    <>
      <Stepper states={["done", "done", "done", "done", "current", "current"]} />
      <Main>
        <PageTitle
          title="Action tracker"
          intro="Simulated next actions, responsibilities and review triggers for each parcel. No real approval is recorded here."
          action={
            <button type="button" disabled className="min-h-11 cursor-not-allowed rounded-lg border border-red bg-white px-4 py-2.5 text-[15px] font-semibold text-red opacity-70">
              Reset demo data
            </button>
          }
        />
        <div role="note" className="flex flex-wrap items-center gap-x-4 gap-y-1.5 rounded-[10px] bg-info-soft px-4 py-3 text-sm text-info-ink">
          <strong>Stored in this browser only.</strong>
          <span>Edits will not be shared with other users and are not an audit trail. In this mockup, editing and reset are shown but not yet active.</span>
        </div>

        <Card aria-label="Actions" className="overflow-hidden">
          <TableScroll label="Action table, scrolls sideways on small screens">
            <table className="w-full min-w-[1060px] border-collapse text-sm">
              <caption className="px-4 py-3.5 text-left text-[13px] text-subtle">
                12 parcels · approval status is simulated and never shows “approved”
              </caption>
              <thead>
                <tr className="bg-canvas text-left text-body">
                  <th scope="col" className="px-4 py-2.5 font-semibold">Parcel</th>
                  <th scope="col" className="px-3 py-2.5 font-semibold">Pathway</th>
                  <th scope="col" className="px-3 py-2.5 font-semibold">Responsible agency</th>
                  <th scope="col" className="px-3 py-2.5 font-semibold">Next action</th>
                  <th scope="col" className="px-3 py-2.5 font-semibold">Status</th>
                  <th scope="col" className="px-3 py-2.5 font-semibold">Due</th>
                  <th scope="col" className="px-3 py-2.5 font-semibold">Review trigger</th>
                  <th scope="col" className="px-4 py-2.5 font-semibold"><span className="sr-only">Edit</span></th>
                </tr>
              </thead>
              <tbody>
                {first && (
                  <>
                    <tr className="border-t border-line-soft bg-teal-wash align-top">
                      <th scope="row" className="whitespace-nowrap px-4 py-3 text-left">
                        <div className="flex flex-col gap-1">
                          <span>{first.id}</span>
                          <span className="text-[11px] font-bold text-teal-ink">Edited locally</span>
                        </div>
                      </th>
                      <td className={td}>{first.path}</td>
                      <td className={td}>{first.agency}</td>
                      <td className={td}>{first.next}</td>
                      <td className={td}><Pill tone={STATUS_TONE[first.status]}>{first.status}</Pill></td>
                      <td className={`${td} whitespace-nowrap`}>{first.due}</td>
                      <td className={td}>{first.trigger}</td>
                      <td className="px-4 py-3 text-[13px] font-semibold text-teal-ink">Editing</td>
                    </tr>
                    <tr className="bg-[#f0f9f7]">
                      <td colSpan={8} className="px-4 pb-4">
                        <form
                          aria-label={`Edit action for ${first.id}`}
                          className="grid grid-cols-[repeat(auto-fit,minmax(220px,1fr))] items-end gap-x-4 gap-y-3.5 rounded-[10px] border border-teal bg-white p-4"
                        >
                          <Field id="a-agency" label="Responsible agency">
                            <select id="a-agency" defaultValue={first.agency} className={`${inputCls} text-sm`}>
                              <option>{first.agency}</option>
                              <option>JKPTG</option>
                              <option>MOF</option>
                            </select>
                          </Field>
                          <Field id="a-status" label="Approval status (simulated)">
                            <select id="a-status" defaultValue="In consultation" className={`${inputCls} text-sm`}>
                              <option>Not started</option>
                              <option>In consultation</option>
                              <option>Pending approval</option>
                              <option>On hold</option>
                            </select>
                          </Field>
                          <Field id="a-due" label="Due date">
                            <input id="a-due" type="date" defaultValue="2027-01-15" className={`${inputCls} text-sm`} />
                          </Field>
                          <Field id="a-next" label="Next action" className="col-span-full">
                            <input id="a-next" type="text" defaultValue={first.next} className={`${inputCls} text-sm`} />
                          </Field>
                          <Field id="a-trig" label="Review trigger" className="col-span-full">
                            <input id="a-trig" type="text" defaultValue={first.trigger} className={`${inputCls} text-sm`} />
                          </Field>
                          <div className="col-span-full flex flex-wrap gap-2.5">
                            <button type="button" disabled className="min-h-11 cursor-not-allowed rounded-lg bg-teal px-[18px] py-2.5 text-[15px] font-semibold text-white opacity-70">
                              Save in this browser
                            </button>
                            <button type="button" disabled className="min-h-11 cursor-not-allowed rounded-lg border border-field bg-white px-[18px] py-2.5 text-[15px] font-semibold text-body opacity-70">
                              Cancel
                            </button>
                            <span className="self-center text-[13px] text-subtle">Saving is not active in this mockup.</span>
                          </div>
                        </form>
                      </td>
                    </tr>
                  </>
                )}
                {rest.map((r) => (
                  <tr key={r.id} className="border-t border-line-soft align-top">
                    <th scope="row" className="whitespace-nowrap px-4 py-3 text-left">{r.id}</th>
                    <td className={td}>{r.path}</td>
                    <td className={td}>{r.agency}</td>
                    <td className={td}>{r.next}</td>
                    <td className={td}><Pill tone={STATUS_TONE[r.status]}>{r.status}</Pill></td>
                    <td className={`${td} whitespace-nowrap`}>{r.due}</td>
                    <td className={td}>{r.trigger}</td>
                    <td className="px-4 py-3" />
                  </tr>
                ))}
              </tbody>
            </table>
          </TableScroll>
        </Card>
      </Main>
    </>
  );
}
