import { fireEvent, render, screen } from '@testing-library/react';
import { expect, it } from 'vitest';
import { getProjectById } from '../config';
import ProjectIdentity from './ProjectIdentity';
import ProjectAction from './ProjectAction';

it('明确 ARK 与 WORLD 是同一档案的不同呈现入口', () => {
  const project = getProjectById('ark');
  render(<><ProjectIdentity project={project} /><ProjectAction project={project} /></>);
  expect(screen.getByRole('heading', { name: project.name })).toBeVisible();
  fireEvent.click(screen.getByRole('button', { name: /显示.*详情/ }));
  expect(screen.getByText(/ARK \/ WORLD 使用同一世界档案，仅呈现方式不同/)).toBeInTheDocument();
});
