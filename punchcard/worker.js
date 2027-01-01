// Keeps the engine off the page's own thread, so the page never freezes and can always stop a job.
// One worker answers questions and another runs the job.
import { Desk, Job } from './engine.js'
let desk, job
onmessage = ({ data }) => {
  if (data.module) desk = new Desk(data.module)
  if (data.question) {
    try {
      const answer = desk.ask(data.question, data.picture)
      postMessage({ id: data.id, answer }, answer.file ? [answer.file.buffer] : [])
    } catch (error) { postMessage({ id: data.id, error: error.message }) }
  } else if (data.order) {
    job = new Job(desk.module, data.order, message => postMessage(message))
    job.run()
  } else if (data.answer) job.answer(data.answer)
}
