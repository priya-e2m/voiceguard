// @vitest-environment jsdom
import {afterEach,expect,it,vi} from 'vitest';
import {cleanup,render,screen} from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import {MemoryRouter} from 'react-router-dom';
import {ProfileMenu} from './ProfileMenu';

afterEach(cleanup);
it('opens account options and closes them with Escape',async()=>{
 const user=userEvent.setup();
 render(<MemoryRouter><ProfileMenu user={{name:'Priya Shah',email:'priya@example.com'}} onLogout={vi.fn()}/></MemoryRouter>);
 const trigger=screen.getByRole('button',{name:'Profile menu for Priya Shah'});
 await user.click(trigger);
 expect(screen.getByRole('link',{name:'Account'}).getAttribute('href')).toBe('/account');
 expect(screen.getByText('priya@example.com',{selector:'.profile-identity span'})).toBeTruthy();
 await user.keyboard('{Escape}');
 expect(trigger.getAttribute('aria-expanded')).toBe('false');
 expect(document.activeElement).toBe(trigger);
});
